"""Analytics platform routes: query engine, drill-down, catalog, insights, health, goals, stats."""

from fastapi import APIRouter

from booklib.api.deps import SessionDep
from booklib.schemas.analytics import AnalyticsQuery, BooksPage, BooksQuery, QueryResult
from booklib.services.analytics import drilldown, engine

analytics_router = APIRouter(prefix="/analytics", tags=["analytics"])


@analytics_router.post("/query", response_model=QueryResult)
async def run_query(body: AnalyticsQuery, session: SessionDep) -> QueryResult:
    """Run one query against the library dataset (see GET /analytics/catalog for valid keys)."""
    return await engine.run_query(session, body)


@analytics_router.post("/books", response_model=BooksPage)
async def drill_down(body: BooksQuery, session: SessionDep) -> BooksPage:
    """Drill-down: the books matching a filter (same language as /analytics/query)."""
    return await drilldown.list_books(session, body)


router = APIRouter()
router.include_router(analytics_router)
