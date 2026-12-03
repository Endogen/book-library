"""Analytics platform routes: query engine, drill-down, catalog, insights, health, goals."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from booklib.api.deps import AuthDep, SessionDep, ViewerDep
from booklib.schemas.analytics import (
    AnalyticsQuery,
    BooksPage,
    BooksQuery,
    CatalogResponse,
    GoalsInput,
    GoalsResponse,
    HealthReport,
    InsightsResponse,
    QueryResult,
)
from booklib.services.analytics import describe, drilldown, goals, health, insights, privacy
from booklib.services.analytics.cache import ResultCache
from booklib.services.viewer import OWNER

router = APIRouter(prefix="/analytics", tags=["analytics"])


def get_cache(request: Request) -> ResultCache:
    """One result cache per application instance (created on first use)."""
    state = request.app.state
    if getattr(state, "analytics_cache", None) is None:
        state.analytics_cache = ResultCache()
    return state.analytics_cache


CacheDep = Annotated[ResultCache, Depends(get_cache)]


@router.get("/catalog", response_model=CatalogResponse)
async def catalog() -> CatalogResponse:
    """The semantic layer: every measure, dimension, filter field, operator and limit."""
    return describe.build_catalog()


@router.post("/query", response_model=QueryResult)
async def run_query(
    body: AnalyticsQuery, session: SessionDep, cache: CacheDep, viewer: ViewerDep
) -> QueryResult:
    """Run one query against the library dataset (see GET /analytics/catalog for valid keys).

    A visitor gets 403 `owner_only` when the query touches a catalog entry flagged
    `owner_only` (spend, purchase date and shop, location, loans, digital copies)."""
    privacy.guard_query(body, viewer)
    return await cache.run(session, body)


@router.post("/books", response_model=BooksPage)
async def drill_down(body: BooksQuery, session: SessionDep, viewer: ViewerDep) -> BooksPage:
    """Drill-down: the books matching a filter (same language as /analytics/query).

    Rows are redacted for visitors like `GET /books`."""
    return await drilldown.list_books(session, body, viewer)


@router.get("/insights", response_model=InsightsResponse)
async def get_insights(
    session: SessionDep, viewer: ViewerDep, limit: Annotated[int, Query(ge=1, le=50)] = 12
) -> InsightsResponse:
    """Ranked plain-language insights, each with a drill-down filter (empty for tiny libraries).

    Insights built from private data (spend, value since purchase, digital copies) are left out
    for visitors."""
    return await insights.generate(session, viewer, limit)


@router.get("/health", response_model=HealthReport)
async def get_health(session: SessionDep, viewer: ViewerDep) -> HealthReport:
    """Data-quality report: counts, severity, drill-down filter and examples per check.

    Checks on private fields (purchase price) are left out for visitors."""
    return await health.report(session, viewer)


@router.get("/goals", response_model=GoalsResponse)
async def get_goals(
    session: SessionDep,
    viewer: ViewerDep,
    year: Annotated[int | None, Query(ge=1900, le=2200)] = None,
) -> GoalsResponse:
    """Yearly reading/buying goals with progress and an on-track projection (default: this year).

    The buying goals (count, budget, spend) are owner-only and null for visitors."""
    return await goals.progress(session, year or date.today().year, viewer=viewer)


@router.put("/goals", response_model=GoalsResponse, dependencies=[AuthDep])
async def put_goals(
    body: GoalsInput,
    session: SessionDep,
    year: Annotated[int | None, Query(ge=1900, le=2200)] = None,
) -> GoalsResponse:
    """Set goals (partial: omitted fields are kept, null clears); returns the new progress."""
    await goals.update_targets(session, body)
    return await goals.progress(session, year or date.today().year, viewer=OWNER)
