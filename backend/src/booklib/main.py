"""FastAPI application factory and uvicorn entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from booklib import __version__
from booklib.api.errors import register_error_handlers
from booklib.api.router import api_router
from booklib.config import Settings
from booklib.db import make_engine, make_session_factory
from booklib.providers.registry import ProviderRegistry, default_registry
from booklib.services.bootstrap import bootstrap
from booklib.services.remote_fetch import RemoteFetcher
from booklib.services.thumbnail_cache import ThumbnailCache


def create_app(
    settings: Settings | None = None, registry: ProviderRegistry | None = None
) -> FastAPI:
    settings = settings or Settings()
    engine = make_engine(settings.database_url)
    session_factory = make_session_factory(engine)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.auth = await bootstrap(session_factory, settings)
        yield
        await engine.dispose()

    app = FastAPI(
        title="Codex",
        version=__version__,
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.engine = engine
    app.state.session_factory = session_factory
    app.state.provider_registry = registry or default_registry
    app.state.remote_fetcher = RemoteFetcher()
    app.state.thumbnail_cache = ThumbnailCache(settings.thumbnail_cache_mb * 1024 * 1024)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Range", "Accept-Ranges", "ETag", "Retry-After"],
    )
    register_error_handlers(app)
    app.include_router(api_router, prefix="/api/v1")
    # Extension point: other agents mount extra ASGI apps here (e.g. the MCP server at /mcp).
    return app


def run() -> None:
    uvicorn.run("booklib.main:create_app", factory=True, host="0.0.0.0", port=8000)
