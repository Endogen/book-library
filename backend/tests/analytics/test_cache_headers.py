"""``Cache-Control`` on the analytics reads: what a shared cache may keep, and what never.

Visitors get identical answers, so those may be cached briefly. The owner's answers differ
(private data), so they must never be stored by a shared cache, and the cache must key on who
is asking (``Vary: Cookie, Authorization``) in case a proxy ignores ``private``.
"""

import httpx
import pytest
from fastapi import FastAPI

from tests.helpers import create_book

API = "/api/v1/analytics"
PER_VIEWER_READS = ("/insights", "/health", "/goals")
VISITOR_CACHE = "public, max-age=60"
OWNER_CACHE = "private, no-store"


def vary(response: httpx.Response) -> set[str]:
    return {part.strip().lower() for part in response.headers.get("vary", "").split(",")}


@pytest.fixture
async def owner_token(auth: httpx.AsyncClient) -> str:
    created = await auth.post("/api/v1/tokens", json={"name": "headers"})
    return created.json()["token"]


@pytest.mark.parametrize("path", PER_VIEWER_READS)
async def test_visitor_reads_may_be_cached_briefly_per_requester(
    anonymous: httpx.AsyncClient, path: str
) -> None:
    response = await anonymous.get(API + path)
    assert response.status_code == 200
    assert response.headers["cache-control"] == VISITOR_CACHE
    assert {"cookie", "authorization"} <= vary(response)


@pytest.mark.parametrize("path", PER_VIEWER_READS)
async def test_owner_reads_are_never_stored_by_a_shared_cache(
    auth: httpx.AsyncClient, path: str
) -> None:
    response = await auth.get(API + path)
    assert response.status_code == 200
    assert response.headers["cache-control"] == OWNER_CACHE
    assert {"cookie", "authorization"} <= vary(response)


@pytest.mark.parametrize("path", PER_VIEWER_READS)
async def test_an_api_token_is_the_owner_too(
    anonymous: httpx.AsyncClient, owner_token: str, path: str
) -> None:
    response = await anonymous.get(API + path, headers={"Authorization": f"Bearer {owner_token}"})
    assert response.headers["cache-control"] == OWNER_CACHE


@pytest.mark.parametrize("path", PER_VIEWER_READS)
async def test_a_bad_cookie_or_token_is_a_visitor_with_the_visitor_answer(
    anonymous: httpx.AsyncClient, path: str
) -> None:
    bad = await anonymous.get(API + path, headers={"Authorization": "Bearer cdx_nope"})
    forged = await anonymous.get(API + path, headers={"Cookie": "codex_session=forged"})
    for response in (bad, forged):
        assert response.headers["cache-control"] == VISITOR_CACHE


async def test_the_publicly_cacheable_body_holds_no_owner_data(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    await create_book(auth, title="Dear", buy_price=99.0, location="Safe")
    await auth.put(f"{API}/goals", json={"buying_target": 5, "buying_budget": 100})
    owner = await auth.get(f"{API}/goals")
    visitor = await anonymous.get(f"{API}/goals")
    assert owner.json()["buying_target"] is not None
    assert owner.headers["cache-control"] == OWNER_CACHE
    assert visitor.headers["cache-control"] == VISITOR_CACHE
    assert visitor.json()["buying_target"] is None
    assert "99" not in visitor.text and "Safe" not in visitor.text


async def test_the_catalog_is_the_same_for_everyone_so_it_is_public_for_all(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    for http in (auth, anonymous):
        response = await http.get(f"{API}/catalog")
        assert response.headers["cache-control"] == "public, max-age=300"


async def test_query_and_drill_down_answers_are_not_stored(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    for http in (auth, anonymous):
        query = await http.post(f"{API}/query", json={"measures": ["books"]})
        drill = await http.post(f"{API}/books", json={})
        assert query.headers["cache-control"] == "no-store"
        assert drill.headers["cache-control"] == "no-store"


async def test_no_owner_response_of_any_analytics_get_route_is_public(
    app: FastAPI, auth: httpx.AsyncClient
) -> None:
    """Guard for routes added later: whatever the owner reads must say it is not shareable."""
    checked = 0
    for path, operations in app.openapi()["paths"].items():
        if not path.startswith(API) or "get" not in operations or "{" in path:
            continue
        response = await auth.get(path)
        if path.endswith("/catalog"):
            continue  # identical for every requester by design
        assert "public" not in response.headers.get("cache-control", ""), path
        checked += 1
    assert checked >= 3
