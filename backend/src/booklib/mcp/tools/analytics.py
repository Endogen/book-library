"""Answering questions about the collection: overview, the query language, insights, health."""

from datetime import date
from typing import Annotated, Any, Literal

from mcp_types import CallToolResult
from pydantic import Field

from booklib.mcp import overview, present
from booklib.mcp.context import Context, runtime_of, viewer_for
from booklib.mcp.errors import QUERY_EXAMPLES
from booklib.mcp.registry import tool
from booklib.mcp.reply import reply
from booklib.schemas.analytics import (
    AnalyticsQuery,
    BucketOverride,
    CompareMode,
    DatePreset,
    DateWindow,
    FilterGroup,
    QueryResult,
    SortSpec,
    TimeGrain,
)
from booklib.schemas.book_filters import BookFilters
from booklib.services.analytics import goals, health, insights, privacy

SHOWN_TOTALS = 6
Section = Literal["all", "measures", "dimensions", "fields"]


@tool("Collection overview", read_only=True)
async def collection_overview(ctx: Context) -> CallToolResult:
    """A small summary of the whole collection: READ THIS FIRST when you know nothing yet.

    Returns totals (books, pages, authors, read/unread, average rating, money spent, live
    value), the reading-status split, the top authors / categories / tags / languages and the
    data-quality score (0-100), plus pointers to the next tools. One cheap call; for anything
    more specific use search_books or analytics_query."""
    view = await overview.collection_overview(runtime_of(ctx), viewer_for(ctx))
    summary = (
        f"{view['total_books']} books ({view['read']} read, {view['unread']} unread), "
        f"{view['distinct_authors']} authors, live value {view['live_value']} {view['currency']}"
    )
    return reply(summary, **view)


@tool("Analytics catalogue", read_only=True)
async def analytics_catalog(
    ctx: Context,
    section: Annotated[
        Section, Field(description="Which part to return; 'all' includes operators and limits")
    ] = "all",
) -> CallToolResult:
    """List every measure, dimension and filter field that analytics_query understands.

    Call this once before writing a non-trivial analytics_query (or after an 'invalid query'
    error). Measures are what you compute (books, pages, avg_rating, spent, live_value,
    read_pct ...); dimensions are what you group by (author, category, tag, language,
    published_decade, read_status, finished_at ...); `fields` are extra filter-only fields.
    Also returns the filter operators per value kind, time grains, date presets and limits."""
    view = overview.catalog_view(viewer_for(ctx), section)
    sizes = ", ".join(f"{len(v)} {k}" for k, v in view.items() if isinstance(v, list))
    return reply(f"Analytics catalogue ({sizes})", **view)


QUERY_DESCRIPTION = f"""Run an aggregate query over the library and get rows + totals.

Use for counts, sums, averages and distributions: "what is my collection worth", "books per
decade", "pages read per month", "spend per year vs last year", "average rating by author".
Pick `measures` (what to compute) and optional `dimensions` (up to 3 group-by keys); filter with
`book_filters` (same params as search_books, e.g. {{"author": ["Terry Pratchett"]}}) and/or a
`filter` tree {{"op":"and|or","children":[{{"field","op","value"}} | nested group]}}. Operators:
eq neq in nin gt gte lt lte between contains is_null not_null. Time: `date_range`
(last_30d, last_90d, last_12m, ytd, all or {{"from","to"}}) applies to `date_field` (added_at,
bought_at, started_at, finished_at); `time_grain` day|week|month|quarter|year; `compare`
previous_period|previous_year adds a delta. Unknown keys are rejected WITH the valid keys: call
analytics_catalog for the full list. To list the books behind a row, pass the same filters to
search_books. Rows are capped by `limit` (default 100, max 1000); each row of a multi-value
dimension (author, tag, category) counts a book once per value, `totals` count it once.

{QUERY_EXAMPLES}"""


def _totals_text(totals: dict[str, Any]) -> str:
    shown = list(totals.items())[:SHOWN_TOTALS]
    return ", ".join(f"{key}={value}" for key, value in shown)


def query_view(result: QueryResult) -> dict[str, Any]:
    comparison = result.comparison
    return {
        "columns": [
            {"key": c.key, "label": c.label, "kind": c.kind, "unit": c.unit} for c in result.columns
        ],
        "rows": result.rows,
        "totals": result.totals,
        "comparison": {
            "range": comparison.range.model_dump(mode="json", by_alias=True),
            "totals": comparison.totals,
            "delta": {k: v.model_dump() for k, v in comparison.delta.items()},
        }
        if comparison
        else None,
        "meta": {
            "row_count": result.meta.row_count,
            "truncated": result.meta.truncated,
            "cached": result.meta.cached,
            "date_range": result.meta.date_range.model_dump(mode="json", by_alias=True)
            if result.meta.date_range
            else None,
        },
    }


@tool("Analytics query", read_only=True, description=QUERY_DESCRIPTION)
async def analytics_query(
    ctx: Context,
    measures: Annotated[
        list[str] | None,
        Field(
            min_length=1, max_length=20, description="Measure keys to compute; default ['books']"
        ),
    ] = None,
    dimensions: Annotated[
        list[str] | None, Field(max_length=3, description="Group-by dimension keys (max 3)")
    ] = None,
    book_filters: Annotated[
        BookFilters | None,
        Field(description='search_books-style filters, lists for repeated values: {"tag":["x"]}'),
    ] = None,
    filter: Annotated[
        FilterGroup | None, Field(description="Nested and/or filter tree over any field")
    ] = None,
    date_range: Annotated[
        DatePreset | DateWindow | None, Field(description="Preset or {'from','to'} (inclusive)")
    ] = None,
    date_field: Annotated[
        str | None,
        Field(description="Date dimension date_range applies to; default added_at"),
    ] = None,
    time_grain: Annotated[TimeGrain | None, Field(description="Default month")] = None,
    sort: Annotated[
        list[SortSpec] | None, Field(description="[{'by': key, 'dir': 'asc'|'desc'}]")
    ] = None,
    limit: Annotated[int, Field(ge=1, le=1000, description="Max rows (default 100)")] = 100,
    compare: Annotated[
        CompareMode | None, Field(description="Adds `comparison` (needs a date_range != all)")
    ] = None,
    bucket_overrides: Annotated[
        dict[str, BucketOverride] | None,
        Field(description='Custom buckets: {"pages": {"edges": [200, 400, 800]}}'),
    ] = None,
    gap_fill: Annotated[
        bool | None, Field(description="Zero-fill empty periods/buckets (default true)")
    ] = None,
) -> CallToolResult:
    body = {
        "measures": measures,
        "dimensions": dimensions,
        "book_filters": book_filters,
        "filter": filter,
        "date_range": date_range,
        "date_field": date_field,
        "time_grain": time_grain,
        "sort": sort,
        "limit": limit,
        "compare": compare,
        "bucket_overrides": bucket_overrides,
        "gap_fill": gap_fill,
    }
    query = AnalyticsQuery.model_validate({k: v for k, v in body.items() if v is not None})
    privacy.guard_query(query, viewer_for(ctx))
    rt = runtime_of(ctx)
    async with rt.session() as session:
        result = await rt.analytics_cache().run(session, query)
    truncated = " (truncated: raise limit or filter)" if result.meta.truncated else ""
    return reply(
        f"{result.meta.row_count} rows{truncated}; totals: {_totals_text(result.totals)}",
        **query_view(result),
    )


@tool("Get insights", read_only=True)
async def get_insights(
    ctx: Context,
    limit: Annotated[int, Field(ge=1, le=50, description="How many insights")] = 8,
) -> CallToolResult:
    """Automatically generated, ranked, plain-language observations about the collection
    ("62% of your books are Fiction", "Pratchett is your most collected author (11)",
    "unread backlog = 3 years at your pace", "14 books lack a barcode"). Use to brief the owner
    or to decide what to look at next. Each insight has a `filter`: pass it to search_books to
    list the books behind it. A small or empty collection yields few or none."""
    async with runtime_of(ctx).session() as session:
        found = await insights.generate(session, viewer_for(ctx), limit)
    items = [
        {
            "id": i.id,
            "kind": i.kind,
            "severity": i.severity,
            "title": i.title,
            "text": i.text,
            "value": i.value,
            "filter": present.small_filter(i.filter),
        }
        for i in found.items
    ]
    return reply(
        f"{len(items)} insights for {found.total_books} books",
        total_books=found.total_books,
        insights=items,
    )


@tool("Data quality report", read_only=True)
async def get_data_quality_report(
    ctx: Context,
    only_problems: Annotated[
        bool, Field(description="Hide checks that found nothing (default true)")
    ] = True,
) -> CallToolResult:
    """What is missing or inconsistent in the catalogue, with counts and examples.

    Checks: missing cover / barcode / page count / category / language / summary / price /
    publisher / publication year, probable duplicates, invalid or clashing barcodes, author
    spelling variants, read-but-unrated, series without volume number. Returns a completeness
    `score` (0-100) and per check: `count`, `severity`, `examples` (titles) and, when short, a
    `filter` you can pass to search_books to LIST every affected book (e.g. books without a
    cover). Typical clean-up: this report -> search_books(filter=...) -> update_book /
    set_categories / add_book_by_barcode to fill gaps; find_duplicates for duplicates."""
    async with runtime_of(ctx).session() as session:
        report = await health.report(session, viewer_for(ctx))
    checks = [
        {
            "key": c.key,
            "label": c.label,
            "severity": c.severity,
            "count": c.count,
            "examples": c.examples,
            "filter": present.small_filter(c.filter),
        }
        for c in report.checks
        if c.count or not only_problems
    ]
    return reply(
        f"Completeness score {report.score}/100; {len(checks)} checks"
        f"{' with findings' if only_problems else ''} over {report.total_books} books",
        score=report.score,
        total_books=report.total_books,
        checks=checks,
    )


@tool("Get reading and buying goals", read_only=True)
async def get_goals(
    ctx: Context,
    year: Annotated[
        int | None, Field(ge=1900, le=2200, description="Calendar year; default: this year")
    ] = None,
) -> CallToolResult:
    """Yearly reading and buying goals with progress: books read / bought / money spent against
    the targets, the pace expected by now, a projection and a status (ahead, on_track, behind,
    done, missed). Targets are set by the owner in the web app; unset goals are omitted."""
    async with runtime_of(ctx).session() as session:
        progress = await goals.progress(session, year or date.today().year, viewer=viewer_for(ctx))
    parts = [
        f"{name}: {goal.status} ({goal.done:g}/{goal.target:g})"
        for name, goal in (
            ("reading", progress.reading),
            ("buying", progress.buying_count),
            ("spending", progress.buying_spend),
        )
        if goal
    ]
    return reply(
        f"Goals {progress.year}: " + ("; ".join(parts) if parts else "none set"),
        **progress.model_dump(mode="json"),
    )
