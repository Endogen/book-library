"""Health endpoint, error envelope, OpenAPI and the migrated schema."""

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

from booklib.config import to_asyncpg_url
from booklib.main import create_app
from tests.conftest import client_for, make_settings, run_alembic


async def test_health_reports_database(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "db": "ok"}


async def test_health_is_503_not_500_when_the_database_is_unreachable() -> None:
    # No lifespan: the app is never started, so only the health query touches the dead port.
    app = create_app(make_settings("postgresql://nobody:nothing@127.0.0.1:1/none"))
    async with client_for(app) as http:
        response = await http.get("/api/v1/health")
    assert response.status_code == 503
    assert response.json() == {"status": "degraded", "db": "error"}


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


async def test_migration_is_reversible_and_repeatable(engine: AsyncEngine, pg_url: str) -> None:
    """upgrade -> downgrade base -> upgrade on a scratch database leaves a working schema."""
    scratch = "migration_roundtrip"
    async with engine.connect() as conn:
        autocommit = await conn.execution_options(isolation_level="AUTOCOMMIT")
        await autocommit.execute(text(f"DROP DATABASE IF EXISTS {scratch}"))
        await autocommit.execute(text(f"CREATE DATABASE {scratch}"))
    url = make_url(pg_url).set(database=scratch).render_as_string(hide_password=False)
    run_alembic(url, "upgrade", "head")
    run_alembic(url, "downgrade", "base")
    run_alembic(url, "upgrade", "head")
    async with engine.connect() as conn:
        autocommit = await conn.execution_options(isolation_level="AUTOCOMMIT")
        await autocommit.execute(text(f"DROP DATABASE {scratch}"))


async def test_the_reading_log_migration_builds_the_log_from_existing_books(
    engine: AsyncEngine, pg_url: str
) -> None:
    """0004 gives every started or finished book one read and every lent book an open loan."""
    scratch = "migration_book_records"
    async with engine.connect() as conn:
        autocommit = await conn.execution_options(isolation_level="AUTOCOMMIT")
        await autocommit.execute(text(f"DROP DATABASE IF EXISTS {scratch}"))
        await autocommit.execute(text(f"CREATE DATABASE {scratch}"))
    url = make_url(pg_url).set(database=scratch).render_as_string(hide_password=False)
    run_alembic(url, "upgrade", "0003_wishlist")
    scratch_engine = create_async_engine(to_asyncpg_url(url))
    try:
        async with scratch_engine.begin() as conn:
            await conn.execute(
                text(
                    "INSERT INTO books (title, read_status, started_date, read_date, lent_to) "
                    "VALUES "
                    "('Read', 'read', '2020-01-01', '2020-02-01', NULL), "
                    "('Going', 'reading', '2026-11-01', NULL, 'Ben'), "
                    "('Pile', 'unread', NULL, NULL, '  ')"
                )
            )
        run_alembic(url, "upgrade", "head")
        async with scratch_engine.connect() as conn:
            readings = (
                await conn.execute(
                    text(
                        "SELECT b.title, r.outcome::text, r.started_on::text, r.finished_on::text "
                        "FROM readings r JOIN books b ON b.id = r.book_id ORDER BY b.title"
                    )
                )
            ).all()
            loans = (
                await conn.execute(
                    text(
                        "SELECT b.title, l.borrower, l.returned_on FROM loans l "
                        "JOIN books b ON b.id = l.book_id"
                    )
                )
            ).all()
    finally:
        await scratch_engine.dispose()
        async with engine.connect() as conn:
            autocommit = await conn.execution_options(isolation_level="AUTOCOMMIT")
            await autocommit.execute(text(f"DROP DATABASE {scratch}"))
    assert [tuple(r) for r in readings] == [
        ("Going", "reading", "2026-11-01", None),
        ("Read", "read", "2020-01-01", "2020-02-01"),
    ]
    assert [tuple(row) for row in loans] == [("Going", "Ben", None)]
