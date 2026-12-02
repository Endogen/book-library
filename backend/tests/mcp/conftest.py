"""MCP tests: the real app (embedded Postgres, real providers over a fake web) driven through the
official SDK client."""

from collections.abc import AsyncIterator

import pytest
from fastapi import FastAPI

from booklib.services import tokens
from tests.providers.conftest import builtin_providers, provider_http, web  # noqa: F401


@pytest.fixture
async def token(app: FastAPI) -> AsyncIterator[str]:
    """A live API token (plaintext, as shown once in Settings)."""
    async with app.state.session_factory() as session:
        _, plaintext = await tokens.create_token(session, "test agent")
    yield plaintext
