"""Health endpoint, error envelope, OpenAPI and the migrated schema."""

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession


async def test_health_reports_database(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "db": "ok"}


async def test_unknown_route_uses_error_envelope(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/nope")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


async def test_wrong_method_uses_error_envelope(client: httpx.AsyncClient) -> None:
    response = await client.delete("/api/v1/health")
    assert response.status_code == 405
    assert response.json()["error"]["code"] == "method_not_allowed"


async def test_openapi_served_under_api_docs(client: httpx.AsyncClient) -> None:
    assert (await client.get("/api/docs")).status_code == 200
    schema = (await client.get("/api/openapi.json")).json()
    assert "/api/v1/health" in schema["paths"]


async def test_cors_allows_configured_origin(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/health", headers={"Origin": "http://localhost:3000"})
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert response.headers["access-control-allow-credentials"] == "true"


async def test_migration_creates_search_and_default_provider_machinery(
    session: AsyncSession,
) -> None:
    indexes = {row[0] for row in await session.execute(text("SELECT indexname FROM pg_indexes"))}
    assert {
        "ix_books_search_vector",
        "ix_books_trigrams",
        "uq_provider_settings_single_default",
    } <= indexes
    await session.execute(
        text("INSERT INTO provider_settings (key, is_default) VALUES ('a', true)")
    )
    with pytest.raises(IntegrityError, match="uq_provider_settings_single_default"):
        await session.execute(
            text("INSERT INTO provider_settings (key, is_default) VALUES ('b', true)")
        )
    await session.rollback()
