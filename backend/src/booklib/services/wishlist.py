"""Wishlist use-cases: books the owner wants but does not own yet. No FastAPI imports.

The wishlist is owner-only as a whole (every route needs the owner), so nothing here redacts.
A barcode identifies an edition: it can be wished once and never while it is owned. Without a
barcode, "the same book" means the same normalised title and first author (the import's rule).
"""

import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import ConflictError, NotFoundError
from booklib.exporting.matching import LibraryIndex, title_key
from booklib.models import Book, WishlistItem
from booklib.schemas.wishlist import (
    WishAcquire,
    WishCreate,
    WishFields,
    WishMatch,
    WishMatches,
    WishOut,
    WishUpdate,
)
from booklib.services import books, candidate_import, price_history
from booklib.services.remote_fetch import RemoteFetcher

# Item columns that become the new book's when it is bought (everything else is the wish's own).
BOOK_FIELDS = (
    "title",
    "subtitle",
    "authors",
    "barcode",
    "isbn10",
    "publisher",
    "published_date",
    "language",
    "page_count",
    "summary",
    "series_name",
    "series_index",
    "categories",
    "binding",
    "cover_image_id",
    "metadata_source",
)


def _not_found() -> NotFoundError:
    return NotFoundError("Wishlist item not found", code="wishlist_item_not_found")


async def get_item(session: AsyncSession, item_id: uuid.UUID) -> WishlistItem:
    item = await session.get(WishlistItem, item_id)
    if item is None:
        raise _not_found()
    return item


def _owned_match(index: LibraryIndex, item: WishlistItem) -> uuid.UUID | None:
    if item.barcode:
        return index.barcodes.get(item.barcode)
    return index.keys.get(title_key(item.title, item.authors))


async def present(session: AsyncSession, items: list[WishlistItem]) -> list[WishOut]:
    """Items as served, each with the collection book that is the same one, if any."""
    index = await LibraryIndex.load(session) if items else LibraryIndex()
    out = []
    for item in items:
        view = WishOut.model_validate(item)
        view.owned_book_id = _owned_match(index, item)
        out.append(view)
    return out


async def present_one(session: AsyncSession, item: WishlistItem) -> WishOut:
    return (await present(session, [item]))[0]


async def list_items(session: AsyncSession, limit: int, offset: int) -> tuple[list[WishOut], int]:
    """Most wanted first, newest first within a priority."""
    total = await session.scalar(select(func.count()).select_from(WishlistItem))
    statement = (
        select(WishlistItem)
        .order_by(WishlistItem.priority, WishlistItem.created_at.desc(), WishlistItem.id)
        .limit(limit)
        .offset(offset)
    )
    items = list(await session.scalars(statement))
    return await present(session, items), total or 0


async def _wished_id(
    session: AsyncSession, barcode: str, exclude: uuid.UUID | None
) -> uuid.UUID | None:
    statement = select(WishlistItem.id).where(WishlistItem.barcode == barcode)
    if exclude is not None:
        statement = statement.where(WishlistItem.id != exclude)
    return await session.scalar(statement)


async def _guard_barcode(
    session: AsyncSession, barcode: str | None, exclude: uuid.UUID | None = None
) -> None:
    if not barcode:
        return
    owned = await books.find_by_barcode(session, barcode)
    if owned is not None:
        raise ConflictError(
            f"You already own the book with barcode {barcode}",
            code="already_owned",
            details={"book_id": str(owned)},
        )
    wished = await _wished_id(session, barcode, exclude)
    if wished is not None:
        raise ConflictError(
            f"The book with barcode {barcode} is already on your wishlist",
            code="already_wished",
            details={"item_id": str(wished)},
        )


async def _flush(session: AsyncSession, item: WishlistItem) -> None:
    barcode, item_id = item.barcode, item.id  # read before a rollback expires the instance
    try:
        await session.flush()
    except IntegrityError:  # a concurrent wish took the barcode between check and insert
        await session.rollback()
        await _guard_barcode(session, barcode, item_id)
        raise


async def _stored_values(session: AsyncSession, data: WishFields, *, unset: bool) -> dict[str, Any]:
    values = data.model_dump(exclude_unset=unset, exclude={"cover_url"})
    await books.ensure_images_exist(session, values)
    return values


async def add_item(
    session: AsyncSession, fetcher: RemoteFetcher, data: WishCreate, max_cover_bytes: int
) -> WishlistItem:
    await _guard_barcode(session, data.barcode)
    values = await _stored_values(session, data, unset=False)
    if data.cover_url and values.get("cover_image_id") is None:
        values["cover_image_id"] = await candidate_import.download_cover(
            session, fetcher, data.cover_url, max_cover_bytes
        )
    item = WishlistItem(**values)
    session.add(item)
    await _flush(session, item)
    await session.commit()
    return item


async def update_item(session: AsyncSession, item_id: uuid.UUID, patch: WishUpdate) -> WishlistItem:
    item = await get_item(session, item_id)
    values = await _stored_values(session, patch, unset=True)
    if values.get("barcode") and values["barcode"] != item.barcode:
        await _guard_barcode(session, values["barcode"], item_id)
    for field, value in values.items():
        setattr(item, field, value)
    await _flush(session, item)
    await session.commit()
    return item


async def delete_item(session: AsyncSession, item_id: uuid.UUID) -> None:
    await session.delete(await get_item(session, item_id))
    await session.commit()


def _purchase_values(item: WishlistItem, body: WishAcquire) -> dict[str, Any]:
    values: dict[str, Any] = {field: getattr(item, field) for field in BOOK_FIELDS}
    values["cover_image_id"] = str(item.cover_image_id) if item.cover_image_id else None
    values["series_index"] = str(item.series_index) if item.series_index is not None else None
    values.update(body.model_dump(exclude={"extra"}, exclude_none=True, mode="json"))
    if body.extra is not None:
        values.update(body.extra.model_dump(exclude_unset=True, mode="json"))
    return values


async def _carry_live_quote(session: AsyncSession, item: dict[str, Any], book: Book) -> None:
    """The latest quote of the wish becomes the book's first price-history point."""
    if item["live_price"] is None and item["live_availability"] is None:
        return
    await price_history.record_price(
        session,
        book.id,
        price=item["live_price"],
        currency=item["live_currency"],
        availability=item["live_availability"],
        source=item["live_source"] or "wishlist",
        url=item["live_url"],
        checked_at=item["live_checked_at"],
    )


async def acquire(session: AsyncSession, item_id: uuid.UUID, body: WishAcquire) -> Book:
    """Bought it: create the book from the item and drop the item, in one transaction."""
    item = await get_item(session, item_id)
    data = candidate_import.book_data(_purchase_values(item, body), "The wished book")
    live = {
        name: getattr(item, name)
        for name in (
            "live_price",
            "live_currency",
            "live_availability",
            "live_source",
            "live_url",
            "live_checked_at",
        )
    }
    await session.delete(item)  # flushed with the new book: a failed insert keeps the item
    book = await books.create_book(session, data)
    await _carry_live_quote(session, live, book)
    await session.refresh(book)
    return book


def _ref(row: Book | WishlistItem, match: str) -> WishMatch:
    return WishMatch.model_validate(
        {
            "id": row.id,
            "title": row.title,
            "authors": row.authors,
            "barcode": row.barcode,
            "match": match,
        }
    )


def _same_book(row: Book | WishlistItem, barcode: str | None, key: str | None) -> str | None:
    if barcode and row.barcode == barcode:
        return "barcode"
    if key is not None and title_key(row.title, row.authors) == key:
        return "title"
    return None


async def find_matches(
    session: AsyncSession, barcode: str | None, title: str | None, author: str | None
) -> WishMatches:
    """Owned and wished books that are this one, by barcode or by title and first author."""
    key = title_key(title, [author] if author else []) if title else None
    index = await LibraryIndex.load(session)
    owned_ids = {index.barcodes.get(barcode or ""), index.keys.get(key or "")} - {None}
    owned_rows = await session.scalars(select(Book).where(Book.id.in_(owned_ids)))
    wished_rows = await session.scalars(select(WishlistItem))
    owned = [_ref(b, m) for b in owned_rows if (m := _same_book(b, barcode, key))]
    wished = [_ref(w, m) for w in wished_rows if (m := _same_book(w, barcode, key))]
    return WishMatches(owned=owned, wished=wished)
