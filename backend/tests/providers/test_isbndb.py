"""ISBNdb provider (API key). Not verifiable live without a key: written to the public API docs
(``GET /book/{isbn}``, ``Authorization: <key>``, ``?with_prices=1``) and tested with fixtures."""

import httpx

from tests.helpers import create_book
from tests.providers.support import ISBN, FakeWeb, fixture_json

API = "https://api2.isbndb.com"
BARCODE = "/api/v1/lookup/barcode/"
KEY = "isbndb-secret-key-42"


async def enable(auth: httpx.AsyncClient) -> None:
    response = await auth.put(
        "/api/v1/providers/isbndb", json={"enabled": True, "config": {"api_key": KEY}}
    )
    assert response.status_code == 200, response.text


async def lookup(http: httpx.AsyncClient) -> dict:
    response = await http.get(f"{BARCODE}{ISBN}", params={"provider": "isbndb"})
    assert response.status_code == 200, response.text
    return response.json()["results"][0]


async def test_needs_an_api_key_before_it_can_be_used(auth: httpx.AsyncClient) -> None:
    response = await auth.get(f"{BARCODE}{ISBN}", params={"provider": "isbndb"})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "provider_not_configured"


async def test_lookup_sends_the_key_in_the_authorization_header(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = web.on(f"{API}/book/{ISBN}", file="isbndb_book_9780140449136.json")
    await enable(auth)
    result = await lookup(auth)
    assert route.calls[0].headers["authorization"] == KEY
    candidate = result["candidate"]
    assert candidate["provider"] == "isbndb"
    assert candidate["title"] == "Crime and Punishment"
    assert candidate["authors"] == ["Fyodor Dostoyevsky"]  # inverted, translator dropped
    assert candidate["publisher"] == "Penguin Classics"
    assert candidate["published_date"] == "2003-02-27"
    assert candidate["page_count"] == 720
    assert candidate["language"] == "en"
    assert candidate["binding"] == "paperback"
    assert candidate["summary"].startswith("Raskolnikov")
    assert candidate["cover_url"].endswith("9780140449136.jpg")
    assert candidate["categories"] == ["Classics", "Psychological Fiction", "Russian Literature"]
    assert candidate["list_price"] == "17.00"
    assert candidate["currency"] == "USD"
    assert candidate["provider_url"] == f"https://isbndb.com/book/{ISBN}"
    assert candidate["barcode"] == ISBN
    assert candidate["isbn10"] == "0140449132"


async def test_unknown_isbn_404_is_a_clean_miss(auth: httpx.AsyncClient, web: FakeWeb) -> None:
    web.on(f"{API}/book/{ISBN}", status=404, json_body={"errorMessage": "Not Found"})
    await enable(auth)
    result = await lookup(auth)
    assert result["ok"] is True
    assert result["candidate"] is None


async def test_rejected_key_is_reported_without_leaking_it(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(f"{API}/book/{ISBN}", status=401, json_body={"errorMessage": f"Bad key {KEY}"})
    await enable(auth)
    response = await auth.get(f"{BARCODE}{ISBN}", params={"provider": "isbndb"})
    result = response.json()["results"][0]
    assert result["ok"] is False
    assert "rejected the credentials" in result["error"]
    assert KEY not in response.text


async def test_text_search_queries_by_title_column(auth: httpx.AsyncClient, web: FakeWeb) -> None:
    route = web.on(f"{API}/books/Crime and Punishment", file="isbndb_search_crime.json")
    await enable(auth)
    response = await auth.get(
        "/api/v1/lookup/text",
        params={"title": "Crime and Punishment", "provider": "isbndb"},
    )
    group = response.json()["results"][0]
    assert route.calls[0].url.params["column"] == "title"
    assert {c["barcode"] for c in group["candidates"]} == {"9780679734505", ISBN}


async def test_prices_use_the_currency_the_response_names(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    body = fixture_json("isbndb_book_prices_9780140449136.json")
    for offer in body["book"]["prices"]:
        offer["currency"] = "gbp"
    web.on(f"{API}/book/{ISBN}", json_body=body)
    await enable(auth)
    book = await create_book(auth, title="Crime", barcode=ISBN)
    quote = (await auth.post(f"/api/v1/books/{book['id']}/live/refresh")).json()["answered"][0]
    assert (quote["price"], quote["currency"]) == (10.49, "GBP")


async def test_without_a_currency_in_the_response_the_configured_one_is_used(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(f"{API}/book/{ISBN}", file="isbndb_book_prices_9780140449136.json")
    await auth.put(
        "/api/v1/providers/isbndb",
        json={"enabled": True, "config": {"api_key": KEY, "currency": "eur"}},
    )
    book = await create_book(auth, title="Crime", barcode=ISBN)
    quote = (await auth.post(f"/api/v1/books/{book['id']}/live/refresh")).json()["answered"][0]
    assert quote["currency"] == "EUR"
    result = await lookup(auth)
    assert result["candidate"]["currency"] == "EUR"


async def test_the_default_currency_is_usd_and_the_setting_says_so(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(f"{API}/book/{ISBN}", file="isbndb_book_prices_9780140449136.json")
    await enable(auth)
    schema = (await auth.get("/api/v1/providers")).json()
    isbndb = next(p for p in schema if p["key"] == "isbndb")
    field = next(f for f in isbndb["config_schema"] if f["field"] == "currency")
    assert "USD" in field["label"] and field["required"] is False
    assert (await lookup(auth))["candidate"]["currency"] == "USD"


async def test_a_currency_setting_that_is_not_iso_4217_is_reported_not_guessed(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(f"{API}/book/{ISBN}", file="isbndb_book_9780140449136.json")
    await auth.put(
        "/api/v1/providers/isbndb",
        json={"enabled": True, "config": {"api_key": KEY, "currency": "dollars"}},
    )
    response = await auth.get(f"{BARCODE}{ISBN}", params={"provider": "isbndb"})
    result = response.json()["results"][0]
    assert result["ok"] is False
    assert "ISO 4217" in result["error"]


async def test_text_search_with_an_author_looks_for_both(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = web.on(f"{API}/books/Crime and Punishment Dostoevsky", file="isbndb_search_crime.json")
    await enable(auth)
    response = await auth.get(
        "/api/v1/lookup/text",
        params={"title": "Crime and Punishment", "author": "Dostoevsky", "provider": "isbndb"},
    )
    assert len(response.json()["results"][0]["candidates"]) == 2
    assert "column" not in route.calls[0].url.params  # a title-only column would hide the author


async def test_text_search_request_shape_is_pinned(auth: httpx.AsyncClient, web: FakeWeb) -> None:
    """The shape of ``GET /books/{query}`` as third parties describe it (not checked live)."""
    plain = web.on(f"{API}/books/Crime and Punishment", file="isbndb_search_crime.json")
    both = web.on(f"{API}/books/Crime and Punishment Dostoevsky", file="isbndb_search_crime.json")
    await enable(auth)
    for extra in ({}, {"author": "Dostoevsky"}):
        params = {"title": "Crime and Punishment", "provider": "isbndb", **extra}
        assert (await auth.get("/api/v1/lookup/text", params=params)).status_code == 200
    title_only, with_author = plain.calls[0], both.calls[0]
    assert dict(title_only.url.params) == {"page": "1", "pageSize": "20", "column": "title"}
    assert dict(with_author.url.params) == {"page": "1", "pageSize": "20"}
    for request in (title_only, with_author):
        assert request.method == "GET"
        assert request.headers["Authorization"] == KEY  # the key is a header, never in the URL
        assert KEY not in str(request.url)
    assert with_author.url.raw_path.startswith(b"/books/Crime%20and%20Punishment%20Dostoevsky?")
