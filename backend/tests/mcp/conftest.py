"""MCP tests: the real app (embedded Postgres, real providers over a fake web) driven through the
official SDK client."""

from collections.abc import AsyncIterator, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI

from booklib.providers.http import ProviderHttp
from booklib.services import tokens
from tests.conftest import running_app
from tests.helpers import create_library
from tests.providers.conftest import (  # noqa: F401
    builtin_providers,
    install_fakes,
    provider_http,
    web,
)
from tests.providers.support import FakeWeb

AppFactory = Callable[..., AbstractAsyncContextManager[FastAPI]]


@pytest.fixture
async def token(app: FastAPI) -> AsyncIterator[str]:
    """A live API token (plaintext, as shown once in Settings)."""
    async with app.state.session_factory() as session:
        _, plaintext = await tokens.create_token(session, "test agent")
    yield plaintext


@pytest.fixture
def make_app(pg_url: str, web: FakeWeb, provider_http: ProviderHttp) -> AppFactory:  # noqa: F811
    """Build an extra app with other settings (``mcp_require_token=False`` ...)."""

    @asynccontextmanager
    async def build(**overrides: Any) -> AsyncIterator[FastAPI]:
        async with running_app(pg_url, **overrides) as running:
            install_fakes(running, web, provider_http)
            yield running

    return build


async def new_token(app: FastAPI, name: str = "extra") -> tuple[str, str]:
    """(token id, plaintext) of one more token."""
    async with app.state.session_factory() as session:
        row, plaintext = await tokens.create_token(session, name)
    return str(row.id), plaintext


@pytest.fixture
async def library(auth: httpx.AsyncClient) -> dict[str, dict[str, Any]]:
    """The sample library (9 books), created through REST as the owner; keyed by title."""
    return await create_library(auth)
