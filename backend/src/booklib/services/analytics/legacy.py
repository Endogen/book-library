"""The legacy ``/stats`` conveniences: fixed-shape wrappers over the query engine."""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from booklib.schemas.analytics import (
    AnalyticsQuery,
    DistributionQuery,
    FilterGroup,
    FilterRule,
    SortSpec,
    StatsBucket,
    StatsDistribution,
    StatsOverview,
    StatsTop,
    StatsTopItem,
    TopQuery,
)
from booklib.schemas.book_filters import BookFilters
from booklib.services.analytics import engine

OVERVIEW_MEASURES = {
    "total_books": "books",
    "total_pages": "pages",
    "authors": "authors_distinct",
    "series": "series_distinct",
    "publishers": "publishers_distinct",
    "languages": "languages_distinct",
    "rated_books": "rated_books",
    "avg_rating": "avg_rating",
    "read_books": "books_read",
    "unread_books": "unread_books",
    "spent": "spent",
    "live_value": "live_value",
    "value_delta": "value_delta",
    "files": "files",
}
NULLABLE = {"avg_rating"}  # the one measure without a sensible zero


async def overview(session: AsyncSession, filters: BookFilters) -> StatsOverview:
    query = AnalyticsQuery(measures=list(OVERVIEW_MEASURES.values()), book_filters=filters)
    totals = (await engine.run_query(session, query)).totals
    values: dict[str, Any] = {name: totals[key] for name, key in OVERVIEW_MEASURES.items()}
    for name in OVERVIEW_MEASURES.keys() - NULLABLE:
        values[name] = values[name] or 0
    return StatsOverview(**values)


def _filters(query: BookFilters) -> BookFilters:
    """Just the /books filter params of a richer query model."""
    return BookFilters(**query.model_dump(include=set(BookFilters.model_fields)))


async def top(session: AsyncSession, params: TopQuery) -> StatsTop:
    """The largest values of ``measure`` per ``by`` (rows without a value are skipped)."""
    by, measure = params.by, params.measure
    query = AnalyticsQuery(
        measures=[measure],
        dimensions=[by],
        filter=FilterGroup(children=[FilterRule(field=by, op="not_null")]),
        book_filters=_filters(params),
        sort=[SortSpec(by=measure, dir="desc")],
        limit=params.limit,
    )
    result = await engine.run_query(session, query)
    items = [StatsTopItem(name=str(row[by]), value=row[measure]) for row in result.rows]
    return StatsTop(by=by, measure=measure, items=items)


async def distribution(session: AsyncSession, params: DistributionQuery) -> StatsDistribution:
    """``measure`` per value / bucket / period of ``by``, in natural order, gaps filled."""
    by, measure = params.by, params.measure
    query = AnalyticsQuery(
        measures=[measure],
        dimensions=[by],
        book_filters=_filters(params),
        time_grain=params.time_grain,
    )
    result = await engine.run_query(session, query)
    buckets = [StatsBucket(label=row[by], value=row[measure]) for row in result.rows]
    return StatsDistribution(by=by, measure=measure, buckets=buckets)
