"""Live price refresh: provider quotes -> price_history + the book's live block."""

import httpx

from tests.helpers import create_book
from tests.providers.support import ISBN, FakeWeb

GB = "https://www.googleapis.com/books/v1/volumes"
ISBNDB = f"https://api2.isbndb.com/book/{ISBN}"
AMAZON = "https://webservices.amazon.de/paapi5/getitems"
AMAZON_CONFIG = {
    "access_key": "AK",
    "secret_key": "SK",
    "partner_tag": "codex-21",
    "marketplace": "www.amazon.de",
}


def refresh_url(book: dict) -> str:
    return f"/api/v1/books/{book['id']}/live/refresh"


async def book_with_barcode(http: httpx.AsyncClient) -> dict:
    return await create_book(http, title="Crime and Punishment", barcode=ISBN)


async def enable_isbndb(http: httpx.AsyncClient) -> None:
    await http.put("/api/v1/providers/isbndb", json={"enabled": True, "config": {"api_key": "k"}})


async def enable_amazon(http: httpx.AsyncClient) -> None:
    await http.put("/api/v1/providers/amazon", json={"enabled": True, "config": AMAZON_CONFIG})


async def test_refresh_requires_login(anonymous: httpx.AsyncClient) -> None:
    unknown = "00000000-0000-0000-0000-000000000000"
    response = await anonymous.post(f"/api/v1/books/{unknown}/live/refresh")
    assert response.status_code == 401


async def test_unknown_book_is_404(auth: httpx.AsyncClient) -> None:
    response = await auth.post("/api/v1/books/00000000-0000-0000-0000-000000000000/live/refresh")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "book_not_found"


async def test_a_book_without_barcode_cannot_be_priced(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, title="No barcode")
    response = await auth.post(refresh_url(book))
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "no_barcode"


async def test_without_an_active_price_provider_the_refresh_explains_itself(
    auth: httpx.AsyncClient,
) -> None:
    await auth.put("/api/v1/providers/googlebooks", json={"enabled": False})
    book = await book_with_barcode(auth)
    response = await auth.post(refresh_url(book))
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "no_price_provider"


async def test_quote_is_recorded_and_updates_the_live_block(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(GB, file="googlebooks_for_sale_9780140449136.json")
    book = await book_with_barcode(auth)
    response = await auth.post(refresh_url(book))
    assert response.status_code == 200, response.text
    body = response.json()
    live = body["live"]
    assert live["live_price"] == 9.99
    assert live["live_currency"] == "EUR"  # the provider's own currency, no conversion
    assert live["live_availability"] == "in_stock"
    assert live["live_source"] == "googlebooks"
    assert live["live_url"].startswith("https://play.google.com/store/books/details")
    assert live["live_checked_at"]
    assert [a["provider"] for a in body["answered"]] == ["googlebooks"]
    assert body["answered"][0]["price"] == 9.99
    assert body["failed"] == []
    assert body["no_data"] == []
    stored = (await auth.get(f"/api/v1/books/{book['id']}")).json()
    assert stored["live_price"] == 9.99
    assert [p["source"] for p in stored["price_history"]] == ["googlebooks"]


async def test_every_refresh_asks_the_providers_again_and_adds_a_history_point(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = web.on(GB, file="googlebooks_for_sale_9780140449136.json")
    book = await book_with_barcode(auth)
    await auth.post(refresh_url(book))
    await auth.post(refresh_url(book))
    assert len(route.calls) == 2  # prices are never served from the lookup cache
    history = (await auth.get(f"/api/v1/books/{book['id']}")).json()["price_history"]
    assert len(history) == 2


async def test_all_answers_are_recorded_and_priority_picks_the_live_one(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(GB, file="googlebooks_for_sale_9780140449136.json")
    web.on(ISBNDB, file="isbndb_book_prices_9780140449136.json")
    await enable_isbndb(auth)
    book = await book_with_barcode(auth)
    body = (await auth.post(refresh_url(book))).json()
    assert [a["provider"] for a in body["answered"]] == ["googlebooks", "isbndb"]
    assert body["answered"][1]["price"] == 10.49  # cheapest New offer
    assert body["answered"][1]["currency"] == "USD"
    assert body["live"]["live_source"] == "googlebooks"  # both in stock: lower priority number wins
    history = (await auth.get(f"/api/v1/books/{book['id']}")).json()["price_history"]
    assert {(p["source"], p["currency"]) for p in history} == {
        ("googlebooks", "EUR"),
        ("isbndb", "USD"),
    }


async def test_usable_availability_beats_provider_priority(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(GB, file="googlebooks_isbn_9780140449136.json")  # NOT_FOR_SALE: says nothing
    web.on(ISBNDB, file="isbndb_book_used_only_9780140449136.json")
    await enable_isbndb(auth)
    book = await book_with_barcode(auth)
    body = (await auth.post(refresh_url(book))).json()
    assert body["no_data"] == ["googlebooks"]
    assert body["live"]["live_source"] == "isbndb"
    assert body["live"]["live_availability"] == "used_only"
    assert body["live"]["live_price"] == 6.5


async def test_a_failing_provider_is_reported_and_the_others_still_count(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(GB, file="googlebooks_for_sale_9780140449136.json")
    web.on(AMAZON, method="POST", file="amazon_access_denied.json", status=403)
    await enable_amazon(auth)
    book = await book_with_barcode(auth)
    body = (await auth.post(refresh_url(book))).json()
    assert [a["provider"] for a in body["answered"]] == ["googlebooks"]
    assert [f["provider"] for f in body["failed"]] == ["amazon"]
    assert "403" in body["failed"][0]["error"]
    assert "SK" not in body["failed"][0]["error"]


async def test_amazon_quote_carries_price_availability_and_link(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(GB, status=404)
    web.on(AMAZON, method="POST", file="amazon_getitems_0140449132.json")
    await enable_amazon(auth)
    book = await book_with_barcode(auth)
    live = (await auth.post(refresh_url(book))).json()["live"]
    assert (live["live_price"], live["live_currency"]) == (9.99, "EUR")
    assert live["live_availability"] == "in_stock"
    assert live["live_source"] == "amazon"
    assert live["live_url"].startswith("https://www.amazon.de/dp/0140449132")


async def test_when_every_provider_fails_nothing_is_recorded(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(GB, status=500)
    book = await book_with_barcode(auth)
    response = await auth.post(refresh_url(book))
    assert response.status_code == 200
    body = response.json()
    assert body["answered"] == []
    assert [f["provider"] for f in body["failed"]] == ["googlebooks"]
    assert body["live"]["live_price"] is None
    assert (await auth.get(f"/api/v1/books/{book['id']}")).json()["price_history"] == []


async def test_offerless_amazon_item_counts_as_no_data(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(GB, status=404)
    web.on(AMAZON, method="POST", file="amazon_getitems_no_offers.json")
    await enable_amazon(auth)
    book = await book_with_barcode(auth)
    body = (await auth.post(refresh_url(book))).json()
    assert body["no_data"] == ["amazon"]
    assert body["answered"] == []
