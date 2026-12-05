"""Live prices: ask providers with the ``price`` capability, record history, update the live block.

Every provider answer is appended to ``price_history`` (through ``record_price``). Which answer
becomes the book's *live block* is decided here: usable availability first (in stock, preorder,
used, then out of stock), then provider priority - deliberately not "cheapest", because prices
come in different currencies (no FX) and a stable source keeps value-over-time charts consistent.
Prices are stored in the provider's own currency, as returned.
"""

import asyncio
import contextlib
import logging
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from booklib.config import Settings
from booklib.errors import ValidationFailed
from booklib.models import Book
from booklib.models.enums import Availability
from booklib.providers.base import Capability, PriceQuote, Provider, ProviderConfig
from booklib.providers.registry import ProviderRegistry
from booklib.schemas.lookup import LiveBlock, LiveRefresh, ProviderAnswer, ProviderFailure
from booklib.services import books
from booklib.services import price_history as prices
from booklib.services.lookup import attempt_all
from booklib.services.providers import ProviderState, load_states, usable

logger = logging.getLogger("booklib.prices")

_AVAILABILITY_RANK = {
    Availability.in_stock: 0,
    Availability.preorder: 1,
    Availability.used_only: 2,
    Availability.out_of_stock: 3,
    Availability.unknown: 4,
}


@dataclass
class Collected:
    """What the price providers said about one barcode."""

    quotes: list[PriceQuote] = field(default_factory=list)  # best first
    no_data: list[str] = field(default_factory=list)
    failed: list[ProviderFailure] = field(default_factory=list)


@dataclass
class RefreshSummary:
    """One outcome per book: ``updated`` (answered, no provider failed), ``partial`` (answered,
    but some provider failed: a broken provider must not hide behind the ones that worked),
    ``no_data`` (nobody knew the book), ``failed`` (no answer and a failure, or an exception)."""

    books: int = 0
    updated: int = 0
    partial: int = 0
    no_data: int = 0
    failed: int = 0
    note: str | None = None

    @property
    def has_failures(self) -> bool:
        return bool(self.failed or self.partial)


async def price_states(session: AsyncSession, registry: ProviderRegistry) -> list[ProviderState]:
    return usable(await load_states(session, registry), Capability.price)


async def require_price_states(
    session: AsyncSession, registry: ProviderRegistry
) -> list[ProviderState]:
    states = await price_states(session, registry)
    if not states:
        raise ValidationFailed(
            "No price provider is enabled and configured (Google Books, ISBNdb or Amazon)",
            code="no_price_provider",
        )
    return states


def no_barcode() -> ValidationFailed:
    return ValidationFailed(
        "This book has no barcode, so providers cannot be asked for its price: add one first",
        code="no_barcode",
    )


def _is_usable(quote: PriceQuote) -> bool:
    return quote.price is not None or quote.availability != Availability.unknown


async def collect_quotes(states: list[ProviderState], code: str, timeout_s: float) -> Collected:
    async def call(provider: Provider, config: ProviderConfig) -> PriceQuote | None:
        return await provider.fetch_price(code, config)

    collected = Collected()
    ranked: list[tuple[int, PriceQuote]] = []
    for index, outcome in enumerate(await attempt_all(states, call, timeout_s)):
        if outcome.error is not None:
            collected.failed.append(ProviderFailure(provider=outcome.provider, error=outcome.error))
        elif outcome.value is not None and _is_usable(outcome.value):
            ranked.append((index, outcome.value))
        else:
            collected.no_data.append(outcome.provider)
    ranked.sort(
        key=lambda item: (_AVAILABILITY_RANK[item[1].availability], item[1].price is None, item[0])
    )
    collected.quotes = [quote for _, quote in ranked]
    return collected


async def record_quotes(
    session: AsyncSession, book_id: uuid.UUID, quotes: list[PriceQuote]
) -> None:
    """Append all quotes; the best one is recorded last so it ends up in the live block."""
    start = datetime.now(UTC)
    for offset, quote in enumerate(reversed(quotes)):
        await prices.record_price(
            session,
            book_id,
            price=quote.price,
            currency=quote.currency,
            availability=quote.availability,
            source=quote.source,
            url=quote.url,
            checked_at=start + timedelta(microseconds=offset),
        )


def provider_answer(quote: PriceQuote) -> ProviderAnswer:
    return ProviderAnswer(
        provider=quote.source,
        price=float(quote.price) if quote.price is not None else None,
        currency=quote.currency,
        availability=quote.availability.value,
        url=quote.url,
    )


async def refresh_book(
    session: AsyncSession, registry: ProviderRegistry, book_id: uuid.UUID, timeout_s: float
) -> LiveRefresh:
    book = await books.get_book(session, book_id)
    if not book.barcode:
        raise no_barcode()
    states = await require_price_states(session, registry)
    collected = await collect_quotes(states, book.barcode, timeout_s)
    await record_quotes(session, book_id, collected.quotes)
    await session.refresh(book)
    return LiveRefresh(
        live=LiveBlock.model_validate(book),
        answered=[provider_answer(q) for q in collected.quotes],
        no_data=collected.no_data,
        failed=collected.failed,
    )


async def _barcoded_book_ids(
    session: AsyncSession, book_ids: list[uuid.UUID] | None
) -> list[uuid.UUID]:
    statement = select(Book.id).where(Book.barcode.is_not(None)).order_by(Book.created_at)
    if book_ids is not None:
        statement = statement.where(Book.id.in_(book_ids))
    return list(await session.scalars(statement))


def _tally(summary: RefreshSummary, result: LiveRefresh) -> None:
    if result.answered and result.failed:
        summary.partial += 1
    elif result.answered:
        summary.updated += 1
    elif result.failed:
        summary.failed += 1
    else:
        summary.no_data += 1


async def refresh_all(
    session_factory: async_sessionmaker[AsyncSession],
    registry: ProviderRegistry,
    timeout_s: float,
    book_ids: list[uuid.UUID] | None = None,
) -> RefreshSummary:
    """Refresh every book that has a barcode (or just ``book_ids``), one at a time and politely."""
    summary = RefreshSummary()
    async with session_factory() as session:
        if not await price_states(session, registry):
            summary.note = "No price provider is enabled and configured"
            return summary
        ids = await _barcoded_book_ids(session, book_ids)
    for book_id in ids:
        summary.books += 1
        try:
            async with session_factory() as session:
                _tally(summary, await refresh_book(session, registry, book_id, timeout_s))
        except Exception:  # one bad book must not stop the batch
            logger.exception("Price refresh failed for book %s", book_id)
            summary.failed += 1
    return summary


async def price_refresh_loop(
    session_factory: async_sessionmaker[AsyncSession],
    registry_getter: Callable[[], ProviderRegistry],
    timeout_s: float,
    hours: float,
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
) -> None:
    """Background loop for the app lifespan: refresh every ``hours``; never raises."""
    while True:
        await sleep(hours * 3600)
        try:
            summary = await refresh_all(session_factory, registry_getter(), timeout_s)
            logger.info("Scheduled price refresh finished: %s", summary)
        except Exception:
            logger.exception("Scheduled price refresh failed; will retry next interval")


@contextlib.asynccontextmanager
async def price_refresh_task(
    session_factory: async_sessionmaker[AsyncSession],
    registry_getter: Callable[[], ProviderRegistry],
    settings: Settings,
) -> AsyncIterator[None]:
    """Run the background loop while the app is up (off unless BOOKLIB_PRICE_REFRESH_HOURS > 0)."""
    if settings.price_refresh_hours <= 0:
        yield
        return
    task = asyncio.create_task(
        price_refresh_loop(
            session_factory,
            registry_getter,
            settings.provider_timeout_s,
            settings.price_refresh_hours,
        )
    )
    try:
        yield
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task
