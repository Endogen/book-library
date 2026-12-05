"""Test harness: one embedded Postgres per session, migrated with Alembic, truncated per test."""

import os
import subprocess
import sys
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import httpx
import pgserver
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from booklib.config import Settings, to_asyncpg_url
from booklib.main import create_app

BACKEND_DIR = Path(__file__).resolve().parent.parent
ADMIN_PASSWORD = "correct horse battery"
TABLES = (
    "book_files",
    "readings",
    "loans",
    "quotes",
    "price_history",
    "wishlist_items",
    "books",
    "images",
    "provider_settings",
    "app_settings",
    "api_tokens",
    "dashboards",
)


def run_alembic(url: str, *args: str) -> None:
    env = {**os.environ, "BOOKLIB_DATABASE_URL": url}
    subprocess.run([sys.executable, "-m", "alembic", *args], cwd=BACKEND_DIR, env=env, check=True)


@pytest.fixture(scope="session")
def pg_url(tmp_path_factory: pytest.TempPathFactory) -> Iterator[str]:
    server = pgserver.get_server(tmp_path_factory.mktemp("pgdata"), cleanup_mode="stop")
    url = to_asyncpg_url(server.get_uri())
    run_alembic(url, "upgrade", "head")
    yield url
    server.cleanup()


@pytest.fixture(scope="session")
async def engine(pg_url: str) -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(pg_url)
    yield engine
    await engine.dispose()


@pytest.fixture(autouse=True)
async def _truncate(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        for table in TABLES:  # DELETE is much faster than TRUNCATE on these tiny tables
            await conn.execute(text(f"DELETE FROM {table}"))


def make_settings(pg_url: str, **overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "database_url": pg_url,
        "admin_password": ADMIN_PASSWORD,
        "secret_key": "test-secret-key-not-for-production",
        "login_fail_delay_s": 0,
        "password_time_cost": 1,
        "password_memory_kib": 64,
        **overrides,
    }
    return Settings(_env_file=None, **values)


@asynccontextmanager
async def running_app(pg_url: str, **overrides: Any) -> AsyncIterator[FastAPI]:
    app = create_app(make_settings(pg_url, **overrides))
    async with app.router.lifespan_context(app):
        yield app


@asynccontextmanager
async def running_client(pg_url: str, **overrides: Any) -> AsyncIterator[httpx.AsyncClient]:
    async with running_app(pg_url, **overrides) as app, client_for(app) as http:
        yield http


def client_for(app: FastAPI) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


@pytest.fixture
async def app(pg_url: str) -> AsyncIterator[FastAPI]:
    async with running_app(pg_url) as running:
        yield running


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async with client_for(app) as http:
        yield http


@pytest.fixture
async def anonymous(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """A second client with its own (empty) cookie jar, for comparing public vs admin views."""
    async with client_for(app) as http:
        yield http


@pytest.fixture
async def auth(client: httpx.AsyncClient) -> httpx.AsyncClient:
    """Client with a valid admin session cookie."""
    response = await client.post("/api/v1/auth/login", json={"password": ADMIN_PASSWORD})
    assert response.status_code == 200
    return client


@pytest.fixture
async def session(app: FastAPI) -> AsyncIterator[AsyncSession]:
    factory: async_sessionmaker[AsyncSession] = app.state.session_factory
    async with factory() as db:
        yield db
