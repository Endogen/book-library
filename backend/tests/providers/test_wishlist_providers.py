"""Wishlist items and the providers: candidate covers and live prices (fake web, no network)."""

import httpx

from tests.helpers import png_bytes
from tests.providers.support import ISBN, FakeWeb

API = "/api/v1/wishlist"
GB = "https://www.googleapis.com/books/v1/volumes"
COVER = "https://covers.openlibrary.org/b/id/14935910-L.jpg"


async def test_a_cover_url_is_downloaded_safely(auth: httpx.AsyncClient, web: FakeWeb) -> None:
    web.on(COVER, content=png_bytes(), headers={"content-type": "image/png"})
    response = await auth.post(API, json={"title": "Crime", "cover_url": COVER})
    assert response.status_code == 201, response.text
    image_id = response.json()["cover_image_id"]
    assert image_id
    assert (await auth.get(f"/api/v1/images/{image_id}")).status_code == 200


async def test_a_cover_that_cannot_be_fetched_does_not_lose_the_wish(
    auth: httpx.AsyncClient,
) -> None:
    response = await auth.post(API, json={"title": "Crime", "cover_url": COVER})  # 404 upstream
    assert response.status_code == 201, response.text
    assert response.json()["cover_image_id"] is None


async def test_live_refresh_sets_the_items_live_block(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(GB, file="googlebooks_for_sale_9780140449136.json")
    item = (await auth.post(API, json={"title": "Crime", "barcode": ISBN})).json()
    response = await auth.post(f"{API}/{item['id']}/live/refresh")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["item"]["live_price"] == 9.99
    assert body["item"]["live_currency"] == "EUR"
    assert body["item"]["live_availability"] == "in_stock"
    assert body["item"]["live_source"] == "googlebooks"
    assert body["item"]["live_checked_at"]
    assert [a["provider"] for a in body["answered"]] == ["googlebooks"]
    stored = (await auth.get(f"{API}/{item['id']}")).json()
    assert stored["live_price"] == 9.99


async def test_live_refresh_needs_a_barcode(auth: httpx.AsyncClient) -> None:
    item = (await auth.post(API, json={"title": "No code"})).json()
    response = await auth.post(f"{API}/{item['id']}/live/refresh")
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "no_barcode"


async def test_live_refresh_without_answers_keeps_the_old_block(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    item = (await auth.post(API, json={"title": "Crime", "barcode": ISBN})).json()
    response = await auth.post(f"{API}/{item['id']}/live/refresh")  # Google answers 404
    assert response.status_code == 200, response.text
    assert response.json()["item"]["live_price"] is None
    assert response.json()["answered"] == []


async def test_acquire_carries_the_live_block_into_the_book(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(GB, file="googlebooks_for_sale_9780140449136.json")
    item = (await auth.post(API, json={"title": "Crime", "barcode": ISBN})).json()
    await auth.post(f"{API}/{item['id']}/live/refresh")
    book = (await auth.post(f"{API}/{item['id']}/acquire", json={"buy_price": 9.99})).json()
    detail = (await auth.get(f"/api/v1/books/{book['id']}")).json()
    assert detail["live_price"] == 9.99
    assert detail["live_source"] == "googlebooks"
    assert [p["source"] for p in detail["price_history"]] == ["googlebooks"]
