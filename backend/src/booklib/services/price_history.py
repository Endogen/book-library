"""Price history: record quotes and read them back (fetching quotes is the live-price layer)."""

import uuid
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import NotFoundError
from booklib.models import Book, PriceHistory
from booklib.models.enums import Availability
from booklib.schemas.book import PricePoint


async def list_price_points(
    session: AsyncSession, book_id: uuid.UUID, limit: int | None = None
) -> list[PricePoint]:
    """Newest first."""
    statement = (
        select(PriceHistory)
        .where(PriceHistory.book_id == book_id)
        .order_by(PriceHistory.checked_at.desc(), PriceHistory.id)
    )
    if limit is not None:
        statement = statement.limit(limit)
    return [PricePoint.model_validate(row) for row in await session.scalars(statement)]


async def record_price(
    session: AsyncSession,
    book_id: uuid.UUID,
    *,
    price: Decimal | None,
    currency: str | None,
    availability: Availability,
    source: str,
    url: str | None = None,
    checked_at: datetime | None = None,
) -> PricePoint:
    """Append a quote; if it is newer than the book's current live block, update that too."""
    if await session.scalar(select(Book.id).where(Book.id == book_id)) is None:
        raise NotFoundError("Book not found", code="book_not_found")
    when = checked_at or datetime.now(UTC)
    point = PriceHistory(
        book_id=book_id,
        price=price,
        currency=currency,
        availability=availability,
        source=source,
        checked_at=when,
    )
    session.add(point)
    live_is_older = (Book.live_checked_at.is_(None)) | (Book.live_checked_at <= when)
    await session.execute(
        update(Book)
        .where(Book.id == book_id, live_is_older)
        .values(
            live_price=price,
            live_currency=currency,
            live_availability=availability,
            live_source=source,
            live_url=url,
            live_checked_at=when,
        )
    )
    await session.commit()
    return PricePoint.model_validate(point)


async def count_points(session: AsyncSession) -> int:
    return await session.scalar(select(func.count()).select_from(PriceHistory)) or 0
