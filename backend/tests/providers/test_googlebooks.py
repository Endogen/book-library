"""Google Books provider. Request shape per the public API docs; the 429 body is a real capture
(keyless quota is currently 0 for shared IPs, so a key is effectively needed); the success
fixtures are hand-written to the documented ``volumes`` schema."""

import httpx

from tests.providers.support import ISBN, FakeWeb

API = "https://www.googleapis.com/books/v1/volumes"
BARCODE = "/api/v1/lookup/barcode/"
SECRET = "AIzaSy-SECRET-KEY-123"


async def lookup(http: httpx.AsyncClient, code: str = ISBN) -> dict:
    response = await http.get(f"{BARCODE}{code}", params={"provider": "googlebooks"})
    assert response.status_code == 200, response.text
    return response.json()["results"][0]


async def test_barcode_lookup_normalises_volume_info(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(API, file="googlebooks_isbn_9780140449136.json")
    result = await lookup(client)
    assert result["ok"] is True
    candidate = result["candidate"]
    assert candidate["provider"] == "googlebooks"
    assert candidate["title"] == "Crime and Punishment"
    assert candidate["subtitle"] == "Translated with an Introduction and Notes by David McDuff"
    assert candidate["authors"] == ["Fyodor Dostoyevsky"]
    assert candidate["barcode"] == ISBN
    assert candidate["isbn10"] == "0140449132"
    assert candidate["publisher"] == "Penguin Classics"
    assert candidate["published_date"] == "2003-02-27"
    assert candidate["page_count"] == 720
    assert candidate["language"] == "en"
    assert candidate["summary"].startswith("Raskolnikov")
    assert candidate["categories"] == ["Fiction", "Classics", "Literary", "Psychological Fiction"]
    assert candidate["provider_url"].startswith("https://books.google.com/books/about/")


async def test_cover_url_is_https_without_the_page_curl(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(API, file="googlebooks_isbn_9780140449136.json")
    cover = (await lookup(client))["candidate"]["cover_url"]
    assert cover.startswith("https://books.google.com/books/content?id=SJ3mRQAACAAJ")
    assert "edge=curl" not in cover


async def test_query_is_an_isbn_search_and_keyless_by_default(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = web.on(API, file="googlebooks_isbn_9780140449136.json")
    await lookup(client)
    params = route.calls[0].url.params
    assert params["q"] == f"isbn:{ISBN}"
    assert "key" not in params


async def test_configured_api_key_is_sent_but_never_returned(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = web.on(API, file="googlebooks_isbn_9780140449136.json")
    await auth.put("/api/v1/providers/googlebooks", json={"config": {"api_key": SECRET}})
    response = await auth.get(f"{BARCODE}{ISBN}", params={"provider": "googlebooks"})
    assert route.calls[0].url.params["key"] == SECRET
    assert SECRET not in response.text
    assert SECRET not in (await auth.get("/api/v1/providers")).text


async def test_quota_error_is_reported_and_retried_politely(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = web.on(API, file="googlebooks_quota_429.json", status=429)
    result = await lookup(client)
    assert result["ok"] is False
    assert result["candidate"] is None
    assert "429" in result["error"]
    assert "Queries per day" in result["error"]
    assert len(route.calls) == 3  # first try + 2 retries
    assert web.sleeps == [0.5, 1.0]  # exponential backoff


async def test_error_text_never_contains_the_api_key(auth: httpx.AsyncClient, web: FakeWeb) -> None:
    web.on(API, status=400, json_body={"error": {"message": f"API key not valid: {SECRET}"}})
    await auth.put("/api/v1/providers/googlebooks", json={"config": {"api_key": SECRET}})
    response = await auth.get(f"{BARCODE}{ISBN}", params={"provider": "googlebooks"})
    error = response.json()["results"][0]["error"]
    assert "API key not valid" in error
    assert SECRET not in response.text


async def test_text_search_uses_intitle_inauthor_and_ranks_by_match(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = web.on(API, file="googlebooks_search_crime.json")
    response = await client.get(
        "/api/v1/lookup/text",
        params={"title": "Crime and Punishmnt", "author": "Dostoevsky", "provider": "googlebooks"},
    )
    group = response.json()["results"][0]
    assert route.calls[0].url.params["q"] == 'intitle:"Crime and Punishmnt" inauthor:"Dostoevsky"'
    titles = [c["title"] for c in group["candidates"]]
    assert titles[-1] == "Punishment Park"
    assert group["candidates"][0]["confidence"] > group["candidates"][-1]["confidence"]
    barcodes = {c["barcode"] for c in group["candidates"]}
    assert "9780679734505" in barcodes  # edition-level provider: ISBN-13 kept
    assert None in barcodes  # volume with no ISBN
