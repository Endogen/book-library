"""Hardcover GraphQL provider (bearer token). Field names follow the public schema docs
(editions / books / search); not verifiable live without a token, so fixture-tested."""

import json

import httpx

from tests.providers.support import ISBN, FakeWeb

GRAPHQL = "https://api.hardcover.app/v1/graphql"
BARCODE = "/api/v1/lookup/barcode/"
TOKEN = "hc-secret-token-777"


async def enable(auth: httpx.AsyncClient, token: str = TOKEN) -> None:
    response = await auth.put(
        "/api/v1/providers/hardcover", json={"enabled": True, "config": {"api_token": token}}
    )
    assert response.status_code == 200, response.text


async def lookup(http: httpx.AsyncClient) -> dict:
    response = await http.get(f"{BARCODE}{ISBN}", params={"provider": "hardcover"})
    assert response.status_code == 200, response.text
    return response.json()["results"][0]


async def test_lookup_posts_a_graphql_query_with_bearer_token(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = web.on(GRAPHQL, method="POST", file="hardcover_edition_9780140449136.json")
    await enable(auth)
    candidate = (await lookup(auth))["candidate"]
    request = route.calls[0]
    assert request.headers["authorization"] == f"Bearer {TOKEN}"
    body = json.loads(request.content)
    assert body["variables"] == {"isbn": ISBN}
    assert "isbn_13" in body["query"]
    assert candidate["provider"] == "hardcover"
    assert candidate["title"] == "Crime and Punishment"
    assert candidate["authors"] == ["Fyodor Dostoevsky"]
    assert candidate["publisher"] == "Penguin Classics"
    assert candidate["published_date"] == "2003-02-27"
    assert candidate["page_count"] == 720
    assert candidate["language"] == "en"
    assert candidate["binding"] == "paperback"
    assert candidate["summary"].startswith("A young man")
    assert candidate["cover_url"] == "https://assets.hardcover.app/edition/1/crime.jpg"
    assert candidate["categories"] == ["Classics", "Fiction"]  # genres only, title-cased
    assert candidate["community_rating"] == 4.21
    assert candidate["community_ratings_count"] == 15234
    assert candidate["provider_url"] == "https://hardcover.app/books/crime-and-punishment"
    assert candidate["barcode"] == ISBN


async def test_token_pasted_with_bearer_prefix_is_not_doubled(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = web.on(GRAPHQL, method="POST", file="hardcover_edition_9780140449136.json")
    await enable(auth, f"Bearer {TOKEN}")
    await lookup(auth)
    assert route.calls[0].headers["authorization"] == f"Bearer {TOKEN}"


async def test_unknown_edition_is_a_clean_miss(auth: httpx.AsyncClient, web: FakeWeb) -> None:
    web.on(GRAPHQL, method="POST", file="hardcover_no_edition.json")
    await enable(auth)
    result = await lookup(auth)
    assert result["ok"] is True
    assert result["candidate"] is None


async def test_graphql_errors_become_provider_errors_without_the_token(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(GRAPHQL, method="POST", file="hardcover_error.json")
    await enable(auth)
    response = await auth.get(f"{BARCODE}{ISBN}", params={"provider": "hardcover"})
    result = response.json()["results"][0]
    assert result["ok"] is False
    assert "Malformed Authorization header" in result["error"]
    assert TOKEN not in response.text


async def test_text_search_reads_typesense_hits(auth: httpx.AsyncClient, web: FakeWeb) -> None:
    route = web.on(GRAPHQL, method="POST", file="hardcover_search_crime.json")
    await enable(auth)
    response = await auth.get(
        "/api/v1/lookup/text",
        params={"title": "Crime and Punishment", "author": "Dostoevsky", "provider": "hardcover"},
    )
    candidates = response.json()["results"][0]["candidates"]
    variables = json.loads(route.calls[0].content)["variables"]
    assert variables["query"] == "Crime and Punishment Dostoevsky"
    assert [c["title"] for c in candidates] == ["Crime and Punishment", "Punishment Park"]
    assert candidates[0]["authors"] == ["Fyodor Dostoevsky"]
    assert candidates[0]["published_date"] == "1866"
    assert candidates[0]["page_count"] == 720
    assert candidates[0]["community_rating"] == 4.1
