"""Wishlist routes (owner only, thin: logic is in ``services/wishlist*.py``)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response

from booklib.api.deps import (
    AuthDep,
    ProviderRegistryDep,
    RemoteFetcherDep,
    SessionDep,
    SettingsDep,
)
from booklib.schemas.book import BookOut
from booklib.schemas.types import BarcodeStr
from booklib.schemas.wishlist import (
    WishAcquire,
    WishCreate,
    WishLiveRefresh,
    WishMatches,
    WishOut,
    WishPage,
    WishUpdate,
)
from booklib.services import books, wishlist, wishlist_prices
from booklib.services.viewer import OWNER

# Owner-only as a whole: what someone wants to buy is as private as what they paid.
router = APIRouter(prefix="/wishlist", tags=["wishlist"], dependencies=[AuthDep])


@router.get("", response_model=WishPage)
async def list_wishlist(
    session: SessionDep,
    limit: Annotated[int, Query(ge=1, le=1000)] = 500,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> WishPage:
    """Every wished book, most wanted first (priority high, medium, low), newest first within a
    priority. `owned_book_id` is set when the collection meanwhile has that book."""
    items, total = await wishlist.list_items(session, limit, offset)
    return WishPage(items=items, total=total, limit=limit, offset=offset)


@router.post("", response_model=WishOut, status_code=201)
async def add_to_wishlist(
    body: WishCreate, session: SessionDep, settings: SettingsDep, fetcher: RemoteFetcherDep
) -> WishOut:
    """Wish for a book. `409 already_owned` (with `book_id`) when its barcode is in the
    collection, `409 already_wished` (with `item_id`) when it is on the wishlist already."""
    item = await wishlist.add_item(session, fetcher, body, settings.max_upload_bytes)
    return await wishlist.present_one(session, item)


@router.get("/matches", response_model=WishMatches)
async def wishlist_matches(
    session: SessionDep,
    barcode: Annotated[BarcodeStr, Query()] = None,
    title: Annotated[str | None, Query(max_length=500)] = None,
    author: Annotated[str | None, Query(max_length=200)] = None,
) -> WishMatches:
    """Books owned or wished that are this one: the same barcode, or the same title and first
    author (case and accents ignored). Ask before adding, to warn about a duplicate."""
    return await wishlist.find_matches(session, barcode, title, author)


@router.get("/{item_id}", response_model=WishOut)
async def get_wishlist_item(item_id: uuid.UUID, session: SessionDep) -> WishOut:
    return await wishlist.present_one(session, await wishlist.get_item(session, item_id))


@router.patch("/{item_id}", response_model=WishOut)
async def update_wishlist_item(
    item_id: uuid.UUID, body: WishUpdate, session: SessionDep
) -> WishOut:
    item = await wishlist.update_item(session, item_id, body)
    return await wishlist.present_one(session, item)


@router.delete("/{item_id}", status_code=204)
async def remove_from_wishlist(item_id: uuid.UUID, session: SessionDep) -> Response:
    await wishlist.delete_item(session, item_id)
    return Response(status_code=204)


@router.post("/{item_id}/acquire", response_model=BookOut, status_code=201)
async def acquire_wishlist_item(
    item_id: uuid.UUID, body: WishAcquire, session: SessionDep
) -> BookOut:
    """Bought it: the wished book becomes a book of the collection with all its details and
    cover, plus the purchase given here; the item leaves the wishlist (one transaction).
    `409 barcode_exists` keeps the item when the collection got the barcode meanwhile."""
    book = await wishlist.acquire(session, item_id, body)
    return await books.book_detail(session, book, OWNER)


@router.post("/{item_id}/live/refresh", response_model=WishLiveRefresh)
async def refresh_wishlist_price(
    item_id: uuid.UUID, session: SessionDep, registry: ProviderRegistryDep, settings: SettingsDep
) -> WishLiveRefresh:
    """Ask the price providers (by barcode) for the current price; the best quote becomes the
    item's live block. Only the latest quote is kept until the book is bought."""
    return await wishlist_prices.refresh_item(
        session, registry, item_id, settings.provider_timeout_s
    )
