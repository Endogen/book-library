"""``Cache-Control`` on the dashboards routes (same rule as the analytics reads).

The definitions are identical for owner and visitor, but the owner edits them and must see an edit
at once, while a visitor may be served a briefly cached copy. Writes are never cacheable.
"""

import uuid

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

API = "/api/v1/dashboards"
VISITOR_CACHE = "public, max-age=60"
OWNER_CACHE = "private, no-store"
WIDGET = {
    "id": "w1",
    "type": "bar",
    "title": "Books by category",
    "layout": {"x": 0, "y": 0, "w": 6, "h": 4},
    "query": {"measures": ["books"], "dimensions": ["category"]},
}
BODY = {"name": "Mine", "widgets": [WIDGET]}


def vary(response: httpx.Response) -> set[str]:
    return {part.strip().lower() for part in response.headers.get("vary", "").split(",")}


@pytest.fixture(autouse=True)
async def _clean_dashboards(session: AsyncSession) -> None:
    await session.execute(text("DELETE FROM dashboards"))
    await session.commit()


@pytest.fixture
async def dashboard_id(auth: httpx.AsyncClient) -> str:
    return (await auth.get(API)).json()[0]["id"]


@pytest.fixture
async def owner_token(auth: httpx.AsyncClient) -> str:
    return (await auth.post("/api/v1/tokens", json={"name": "headers"})).json()["token"]


@pytest.mark.parametrize("suffix", ["", "/{id}"])
async def test_visitor_reads_may_be_cached_briefly_per_requester(
    anonymous: httpx.AsyncClient, dashboard_id: str, suffix: str
) -> None:
    response = await anonymous.get(API + suffix.format(id=dashboard_id))
    assert response.status_code == 200
    assert response.headers["cache-control"] == VISITOR_CACHE
    assert {"cookie", "authorization"} <= vary(response)


@pytest.mark.parametrize("suffix", ["", "/{id}"])
async def test_owner_reads_are_never_stored_by_a_shared_cache(
    auth: httpx.AsyncClient, dashboard_id: str, suffix: str
) -> None:
    response = await auth.get(API + suffix.format(id=dashboard_id))
    assert response.status_code == 200
    assert response.headers["cache-control"] == OWNER_CACHE
    assert {"cookie", "authorization"} <= vary(response)


async def test_an_api_token_is_the_owner_and_a_bad_credential_is_a_visitor(
    anonymous: httpx.AsyncClient, owner_token: str
) -> None:
    owner = await anonymous.get(API, headers={"Authorization": f"Bearer {owner_token}"})
    bad = await anonymous.get(API, headers={"Authorization": "Bearer cdx_nope"})
    forged = await anonymous.get(API, headers={"Cookie": "codex_session=forged"})
    assert owner.headers["cache-control"] == OWNER_CACHE
    assert bad.headers["cache-control"] == VISITOR_CACHE
    assert forged.headers["cache-control"] == VISITOR_CACHE


async def test_an_unknown_dashboard_error_is_not_publicly_cacheable(
    anonymous: httpx.AsyncClient,
) -> None:
    response = await anonymous.get(f"{API}/{uuid.uuid4()}")
    assert response.status_code == 404
    assert "public" not in response.headers.get("cache-control", "")


async def test_writes_are_never_cacheable(auth: httpx.AsyncClient, dashboard_id: str) -> None:
    created = await auth.post(API, json=BODY)
    new_id = created.json()["id"]
    responses = [
        created,
        await auth.put(f"{API}/{new_id}", json=BODY),
        await auth.put(f"{API}/order", json={"ids": [new_id, dashboard_id]}),
        await auth.post(f"{API}/restore-defaults"),
        await auth.delete(f"{API}/{new_id}"),
    ]
    for response in responses:
        assert response.status_code < 300
        assert response.headers["cache-control"] == "no-store"


async def test_no_owner_response_of_any_dashboards_get_route_is_public(
    app: FastAPI, auth: httpx.AsyncClient, dashboard_id: str
) -> None:
    """Guard for routes added later: whatever the owner reads must say it is not shareable."""
    checked = 0
    for path, operations in app.openapi()["paths"].items():
        if not path.startswith(API) or "get" not in operations:
            continue
        response = await auth.get(path.replace("{dashboard_id}", dashboard_id))
        assert response.status_code == 200, path
        assert "public" not in response.headers.get("cache-control", ""), path
        checked += 1
    assert checked >= 2
