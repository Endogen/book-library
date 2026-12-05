"""Live price of a wished book: the same providers and ranking as the collection's live prices.

Only the latest quote is kept (the item's live block); the price history starts when the book is
bought, with that quote as its first point (``wishlist.acquire``).
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from booklib.models import WishlistItem
from booklib.providers.base import PriceQuote
from booklib.providers.registry import ProviderRegistry
from booklib.schemas.wishlist import WishLiveRefresh
from booklib.services import live_prices, wishlist


def _apply(item: WishlistItem, quote: PriceQuote) -> None:
    item.live_price = quote.price
    item.live_currency = quote.currency
    item.live_availability = quote.availability
    item.live_source = quote.source
    item.live_url = quote.url
    item.live_checked_at = datetime.now(UTC)


async def refresh_item(
    session: AsyncSession, registry: ProviderRegistry, item_id: uuid.UUID, timeout_s: float
) -> WishLiveRefresh:
    item = await wishlist.get_item(session, item_id)
    if not item.barcode:
        raise live_prices.no_barcode()
    states = await live_prices.require_price_states(session, registry)
    collected = await live_prices.collect_quotes(states, item.barcode, timeout_s)
    if collected.quotes:
        _apply(item, collected.quotes[0])  # best first: availability, then provider priority
        await session.commit()
        await session.refresh(item)
    return WishLiveRefresh(
        item=await wishlist.present_one(session, item),
        answered=[live_prices.provider_answer(q) for q in collected.quotes],
        no_data=collected.no_data,
        failed=collected.failed,
    )
