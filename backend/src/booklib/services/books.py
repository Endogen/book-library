"""Book use-cases (create / read / update / delete / list). No FastAPI imports.

Edits over many books at once (tags, deletion) live in ``book_bulk``."""

import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import ConflictError, NotFoundError, ValidationFailed
from booklib.models import Book, Image
from booklib.models.enums import ReadStatus
from booklib.schemas.book import (
    BookCreate,
    BookFileMeta,
    BookOut,
    BookSummary,
    BookUpdate,
    dump_for_orm,
)
from booklib.schemas.book_filters import BookListQuery, BookSortQuery
from booklib.schemas.book_records import LoanOut, QuoteOut, ReadingOut
from booklib.services import book_filters, covers, isbn, loans, price_history, quotes, reading_log
from booklib.services.analytics import privacy
from booklib.services.files import list_file_meta
from booklib.services.viewer import Viewer, redact_book

PRICE_HISTORY_IN_DETAIL = 30
_IMAGE_FIELDS = ("cover_image_id", "spine_image_id")


def _not_found() -> NotFoundError:
    return NotFoundError("Book not found", code="book_not_found")


async def get_book(session: AsyncSession, book_id: uuid.UUID) -> Book:
    book = await session.get(Book, book_id)
    if book is None:
        raise _not_found()
    return book


async def get_book_by_barcode(session: AsyncSession, raw_barcode: str) -> Book:
    try:
        code = isbn.normalise_barcode(raw_barcode).code
    except isbn.InvalidBarcode as error:
        raise ValidationFailed(str(error), code="invalid_barcode") from error
    book = await session.scalar(select(Book).where(Book.barcode == code))
    if book is None:
        raise _not_found()
    return book


async def find_by_barcode(
    session: AsyncSession, code: str, *, exclude: uuid.UUID | None = None
) -> uuid.UUID | None:
    statement = select(Book.id).where(Book.barcode == code)
    if exclude is not None:
        statement = statement.where(Book.id != exclude)
    return await session.scalar(statement)


async def ensure_images_exist(session: AsyncSession, values: dict[str, Any]) -> None:
    for field in _IMAGE_FIELDS:
        image_id = values.get(field)
        if image_id is not None and await session.get(Image, image_id) is None:
            raise ValidationFailed(
                f"Image {image_id} does not exist; upload it via POST /images first",
                code="image_not_found",
                details={"field": field},
            )


async def _raise_barcode_conflict(
    session: AsyncSession, barcode: str | None, book_id: uuid.UUID
) -> None:
    existing = await find_by_barcode(session, barcode, exclude=book_id) if barcode else None
    if existing is not None:
        raise ConflictError(
            f"A book with barcode {barcode} already exists",
            code="barcode_exists",
            details={"book_id": str(existing)},
        )


async def _flush(session: AsyncSession, book: Book) -> None:
    barcode, book_id = book.barcode, book.id  # read before a rollback expires the instance
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        await _raise_barcode_conflict(session, barcode, book_id)
        raise


def _split_records(values: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """Take the fields the reading log and the loans own out of a write (they mirror those)."""
    owned = {
        name: values.pop(name)
        for name in (*reading_log.READING_FIELDS, "lent_to")
        if name in values
    }
    return values, owned


async def _apply_records(
    session: AsyncSession, book: Book, owned: dict[str, Any], previous: ReadStatus
) -> None:
    reading = {k: v for k, v in owned.items() if k in reading_log.READING_FIELDS}
    if reading:
        await reading_log.apply_status(session, book, reading, previous)
    if "lent_to" in owned:
        await loans.apply_lent_to(session, book, owned["lent_to"])


async def create_book(session: AsyncSession, data: BookCreate) -> Book:
    values, owned = _split_records(dump_for_orm(data, exclude_unset=False))
    await ensure_images_exist(session, values)
    book = Book(**values)
    await covers.derive_spine_color_on_create(session, book)
    session.add(book)
    await _flush(session, book)
    await _apply_records(session, book, owned, ReadStatus.unread)
    await session.commit()
    return book


async def update_book(session: AsyncSession, book_id: uuid.UUID, patch: BookUpdate) -> Book:
    book = await get_book(session, book_id)
    values, owned = _split_records(dump_for_orm(patch, exclude_unset=True))
    await ensure_images_exist(session, values)
    previous_cover, previous_status = book.cover_image_id, book.read_status
    for field, value in values.items():
        setattr(book, field, value)
    if "cover_image_id" in values and "spine_color" not in values:
        await covers.derive_spine_color_on_cover_change(session, book, previous_cover)
    await _flush(session, book)
    await _apply_records(session, book, owned, previous_status)
    await session.commit()
    return book


async def delete_book(session: AsyncSession, book_id: uuid.UUID) -> None:
    book = await get_book(session, book_id)
    await session.delete(book)
    await session.commit()


async def book_detail(session: AsyncSession, book: Book, viewer: Viewer) -> BookOut:
    """The full record; a visitor gets it without the owner's private fields and files."""
    out = BookOut.model_validate(book)
    if viewer.is_owner:
        files: list[BookFileMeta] = await list_file_meta(session, book.id)
        out.files = files
        out.has_file = bool(files)
    out.price_history = await price_history.list_price_points(
        session, book.id, PRICE_HISTORY_IN_DETAIL
    )
    out.readings = [
        ReadingOut.model_validate(r) for r in await reading_log.readings_of(session, book.id)
    ]
    out.loans = [LoanOut.model_validate(loan) for loan in await loans.loans_of(session, book.id)]
    out.quotes = [QuoteOut.model_validate(q) for q in await quotes.quotes_of(session, book.id)]
    return redact_book(out, viewer)


async def get_book_detail(session: AsyncSession, book_id: uuid.UUID, viewer: Viewer) -> BookOut:
    return await book_detail(session, await get_book(session, book_id), viewer)


async def list_books(
    session: AsyncSession, query: BookListQuery, viewer: Viewer
) -> tuple[list[BookSummary], int]:
    privacy.guard_book_list(query, query.sort, viewer)
    conditions = book_filters.build_conditions(query)
    total = await session.scalar(select(func.count()).select_from(Book).where(*conditions))
    statement = (
        select(Book, book_filters.has_file_clause().label("has_file"))
        .where(*conditions)
        .order_by(*book_filters.order_by(query))
        .limit(query.limit)
        .offset(query.offset)
    )
    summaries = []
    for book, has_file in (await session.execute(statement)).all():
        summary = BookSummary.model_validate(book)
        summary.has_file = has_file
        summaries.append(redact_book(summary, viewer))
    return summaries, total or 0


async def matching_ids(
    session: AsyncSession, query: BookSortQuery, viewer: Viewer
) -> list[uuid.UUID]:
    """Every id ``list_books`` would page through for the same filters, in the same order."""
    privacy.guard_book_list(query, query.sort, viewer)
    statement = (
        select(Book.id)
        .where(*book_filters.build_conditions(query))
        .order_by(*book_filters.order_by(query))
    )
    return list(await session.scalars(statement))
