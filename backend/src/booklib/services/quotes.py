"""Passages the owner keeps from a book (docs/design/book-records.md)."""

import uuid
from typing import Any

from sqlalchemy import func, literal, select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import NotFoundError
from booklib.models import Book, Quote
from booklib.schemas.book_records import BookRef, QuoteCreate, QuoteUpdate, QuoteWithBook
from booklib.services.viewer import Viewer


async def quotes_of(session: AsyncSession, book_id: uuid.UUID) -> list[Quote]:
    rows = await session.scalars(
        select(Quote).where(Quote.book_id == book_id).order_by(Quote.created_at)
    )
    return list(rows)


def _not_found() -> NotFoundError:
    return NotFoundError("Quote not found", code="quote_not_found")


async def _get(session: AsyncSession, book_id: uuid.UUID, quote_id: uuid.UUID) -> Quote:
    quote = await session.get(Quote, quote_id)
    if quote is None or quote.book_id != book_id:
        raise _not_found()
    return quote


async def _save(session: AsyncSession, quote: Quote) -> Quote:
    await session.commit()
    await session.refresh(quote)
    return quote


async def add(session: AsyncSession, book: Book, data: QuoteCreate) -> Quote:
    quote = Quote(book_id=book.id, **data.model_dump())
    session.add(quote)
    return await _save(session, quote)


async def update(
    session: AsyncSession, book: Book, quote_id: uuid.UUID, patch: QuoteUpdate
) -> Quote:
    quote = await _get(session, book.id, quote_id)
    for field, value in patch.model_dump(exclude_unset=True).items():
        setattr(quote, field, value)
    return await _save(session, quote)


async def remove(session: AsyncSession, book: Book, quote_id: uuid.UUID) -> None:
    await session.delete(await _get(session, book.id, quote_id))
    await session.commit()


def _folded(column: Any) -> Any:
    """Lower case without accents (``unaccent`` is not in the embedded Postgres)."""
    return func.translate(
        func.lower(column),
        "àáâãäåāăąçćčďèéêëēėęěìíîïīįłñńňòóôõöøōőřśšťùúûüūůűųýÿžźż",
        "aaaaaaaaacccdeeeeeeeeiiiiiilnnnoooooooorsstuuuuuuuuyyzzz",
    )


async def search(
    session: AsyncSession,
    viewer: Viewer,
    *,
    q: str | None,
    book_id: uuid.UUID | None,
    limit: int,
    offset: int,
) -> tuple[list[QuoteWithBook], int]:
    """Quotes newest first; every word of ``q`` is in the text, case and accents ignored.
    Notes are the owner's: null for a visitor."""
    conditions = []
    # every word must appear ("mind killer" finds "mind-killer"); strpos, not LIKE, so a % or _
    # typed by the owner is a character, not a wildcard
    for word in (q or "").split():
        conditions.append(func.strpos(_folded(Quote.text), _folded(literal(word))) > 0)
    if book_id is not None:
        conditions.append(Quote.book_id == book_id)
    total = await session.scalar(select(func.count()).select_from(Quote).where(*conditions))
    statement = (
        select(Quote, Book)
        .join(Book, Book.id == Quote.book_id)
        .where(*conditions)
        .order_by(Quote.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    items = []
    for quote, book in (await session.execute(statement)).all():
        item = QuoteWithBook.model_validate(
            {**_columns(quote), "book": BookRef.model_validate(book)}
        )
        if not viewer.is_owner:
            item.note = None
        items.append(item)
    return items, total or 0


def _columns(row: Quote) -> dict[str, Any]:
    return {column.key: getattr(row, column.key) for column in Quote.__table__.columns}
