"""What every tool, resource and prompt needs from the running application (read live, so tests
and the app lifespan can swap ``app.state`` members)."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.requests import Request

from booklib.api.analytics import get_cache
from booklib.config import Settings
from booklib.mcp.caller import ANONYMOUS, Caller
from booklib.providers.registry import ProviderRegistry
from booklib.services.analytics.cache import ResultCache
from booklib.services.auth import AuthState
from booklib.services.remote_fetch import RemoteFetcher


class McpRuntime:
    """A thin view on ``app.state`` (the same objects the REST routes use)."""

    def __init__(self, app: FastAPI, no_request_caller: Caller = ANONYMOUS) -> None:
        self.app = app
        # Who a message without an HTTP request is: nobody, except on stdio (LOCAL).
        self.no_request_caller = no_request_caller

    @property
    def settings(self) -> Settings:
        return self.app.state.settings

    @property
    def session_factory(self) -> async_sessionmaker[AsyncSession]:
        return self.app.state.session_factory

    @property
    def registry(self) -> ProviderRegistry:
        return self.app.state.provider_registry

    @property
    def fetcher(self) -> RemoteFetcher:
        return self.app.state.remote_fetcher

    @property
    def auth_state(self) -> AuthState:
        return self.app.state.auth

    @property
    def provider_timeout_s(self) -> float:
        return self.settings.provider_timeout_s

    @asynccontextmanager
    async def session(self) -> AsyncIterator[AsyncSession]:
        async with self.session_factory() as session:
            yield session

    def analytics_cache(self) -> ResultCache:
        """The cache the REST analytics routes use (one per application)."""
        return get_cache(Request({"type": "http", "app": self.app}))
