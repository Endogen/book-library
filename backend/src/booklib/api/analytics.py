"""Analytics platform routes: query engine, drill-down, catalog, insights, health, goals, stats."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from booklib.api.deps import AuthDep, SessionDep
from booklib.schemas.analytics import (
    AnalyticsQuery,
    BooksPage,
    BooksQuery,
    CatalogResponse,
    DistributionQuery,
    GoalsInput,
    GoalsResponse,
    HealthReport,
    InsightsResponse,
    QueryResult,
    StatsDistribution,
    StatsOverview,
    StatsTop,
    TopQuery,
)
from booklib.schemas.book_filters import BookFilters
from booklib.services.analytics import describe, drilldown, goals, health, insights, legacy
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


@analytics_router.get("/insights", response_model=InsightsResponse)
async def get_insights(
    session: SessionDep, limit: Annotated[int, Query(ge=1, le=50)] = 12
) -> InsightsResponse:
    """Ranked plain-language insights, each with a drill-down filter (empty for tiny libraries)."""
    return await insights.generate(session, limit)


@analytics_router.get("/health", response_model=HealthReport)
async def get_health(session: SessionDep) -> HealthReport:
    """Data-quality report: counts, severity, drill-down filter and examples per check."""
    return await health.report(session)


@analytics_router.get("/goals", response_model=GoalsResponse)
async def get_goals(
    session: SessionDep, year: Annotated[int | None, Query(ge=1900, le=2200)] = None
) -> GoalsResponse:
    """Yearly reading/buying goals with progress and an on-track projection (default: this year)."""
    return await goals.progress(session, year or date.today().year)


@analytics_router.put("/goals", response_model=GoalsResponse, dependencies=[AuthDep])
async def put_goals(
    body: GoalsInput,
    session: SessionDep,
    year: Annotated[int | None, Query(ge=1900, le=2200)] = None,
) -> GoalsResponse:
    """Set goals (partial: omitted fields are kept, null clears); returns the new progress."""
    await goals.update_targets(session, body)
    return await goals.progress(session, year or date.today().year)


stats_router = APIRouter(prefix="/stats", tags=["stats"])
Filters = Annotated[BookFilters, Query()]


@stats_router.get("/overview", response_model=StatsOverview)
async def stats_overview(session: SessionDep, filters: Filters) -> StatsOverview:
    """Headline numbers (same filter params as /books)."""
    return await legacy.overview(session, filters)


@stats_router.get("/top", response_model=StatsTop)
async def stats_top(session: SessionDep, params: Annotated[TopQuery, Query()]) -> StatsTop:
    """Top values of a dimension (any catalog dimension) ranked by a measure."""
    return await legacy.top(session, params)


@stats_router.get("/distribution", response_model=StatsDistribution)
async def stats_distribution(
    session: SessionDep, params: Annotated[DistributionQuery, Query()]
) -> StatsDistribution:
    """Distribution of a measure over a dimension (buckets for numeric, periods for dates)."""
    return await legacy.distribution(session, params)


router = APIRouter()
router.include_router(analytics_router)
router.include_router(stats_router)
