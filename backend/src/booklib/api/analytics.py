"""Analytics platform routes: query engine, drill-down, catalog, insights, health, goals, stats."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request

from booklib.api.deps import SessionDep
from booklib.schemas.analytics import (
    AnalyticsQuery,
    BooksPage,
    BooksQuery,
    CatalogResponse,
    QueryResult,
)
from booklib.services.analytics import describe, drilldown
from booklib.services.analytics.cache import ResultCache

analytics_router = APIRouter(prefix="/analytics", tags=["analytics"])


def get_cache(request: Request) -> ResultCache:
    """One result cache per application instance (created on first use)."""
    state = request.app.state
    if getattr(state, "analytics_cache", None) is None:
        state.analytics_cache = ResultCache()
    return state.analytics_cache


CacheDep = Annotated[ResultCache, Depends(get_cache)]


@analytics_router.get("/catalog", response_model=CatalogResponse)
async def catalog() -> CatalogResponse:
    """The semantic layer: every measure, dimension, filter field, operator and limit."""
    return describe.build_catalog()


@analytics_router.post("/query", response_model=QueryResult)
async def run_query(body: AnalyticsQuery, session: SessionDep, cache: CacheDep) -> QueryResult:
    """Run one query against the library dataset (see GET /analytics/catalog for valid keys)."""
    return await cache.run(session, body)


@analytics_router.post("/books", response_model=BooksPage)
async def drill_down(body: BooksQuery, session: SessionDep) -> BooksPage:
    """Drill-down: the books matching a filter (same language as /analytics/query)."""
    return await drilldown.list_books(session, body)


router = APIRouter()
router.include_router(analytics_router)
