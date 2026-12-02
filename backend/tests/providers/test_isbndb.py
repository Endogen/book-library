"""ISBNdb provider (API key). Not verifiable live without a key: written to the public API docs
(``GET /book/{isbn}``, ``Authorization: <key>``, ``?with_prices=1``) and tested with fixtures."""

import httpx

from tests.providers.support import ISBN, FakeWeb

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
        params={"title": "Crime and Punishment", "author": "Dostoevsky", "provider": "isbndb"},
    )
    group = response.json()["results"][0]
    assert route.calls[0].url.params["column"] == "title"
    assert {c["barcode"] for c in group["candidates"]} == {"9780679734505", ISBN}
