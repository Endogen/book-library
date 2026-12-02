"""Read-only summaries an agent starts from: the collection overview and the query catalogue."""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from booklib.mcp.runtime import McpRuntime
from booklib.schemas.analytics import AnalyticsQuery, CatalogResponse, SortSpec
from booklib.schemas.book_filters import BookFilters
from booklib.services import site_settings
from booklib.services.analytics import describe, health, legacy

TOP_N = 5
RANKINGS = {
    "by_read_status": ("read_status", 10),
    "top_authors": ("author", TOP_N),
    "top_categories": ("category", TOP_N),
    "top_tags": ("tag", TOP_N),
    "languages": ("language", TOP_N),
}
NEXT_STEPS = [
    "search_books: list or filter books (query, author, tag, read_status ...)",
    "analytics_query: any count / sum / average grouped by author, category, year, ...",
    "get_insights: what is notable; get_data_quality_report: what needs fixing",
]


async def _ranking(
    rt: McpRuntime, session: AsyncSession, dimension: str, limit: int
) -> dict[str, int]:
    query = AnalyticsQuery(
        measures=["books"],
        dimensions=[dimension],
        sort=[SortSpec(by="books", dir="desc")],
        limit=limit + 1,
        gap_fill=False,
    )
    rows = (await rt.analytics_cache().run(session, query)).rows
    known = [row for row in rows if row[dimension] != "Unknown"][:limit]
    return {str(row[dimension]): int(row["books"]) for row in known}


async def collection_overview(rt: McpRuntime) -> dict[str, Any]:
    """Totals, reading state, top authors / categories / tags and the data-quality score."""
    async with rt.session() as session:
        stats = await legacy.overview(session, BookFilters())
        currency = (await site_settings.get_site_settings(session)).currency
        rankings = {
            name: await _ranking(rt, session, dimension, limit)
            for name, (dimension, limit) in RANKINGS.items()
        }
        score = (await health.report(session)).score
    return {
        "total_books": stats.total_books,
        "total_pages": stats.total_pages,
        "distinct_authors": stats.authors,
        "series": stats.series,
        "read": stats.read_books,
        "unread": stats.unread_books,
        "average_rating": stats.avg_rating,
        "money_spent": stats.spent,
        "live_value": stats.live_value,
        "value_change": stats.value_delta,
        "currency": currency,
        "books_with_digital_copies": stats.files,
        "data_quality_score": score,
        **rankings,
        "next": NEXT_STEPS,
    }


def _measure(measure: Any) -> dict[str, Any]:
    return {
        "key": measure.key,
        "label": measure.label,
        "description": measure.description,
        "unit": measure.unit,
    }


def _dimension(dimension: Any) -> dict[str, Any]:
    return {
        "key": dimension.key,
        "label": dimension.label,
        "type": dimension.type,
        "description": dimension.description,
        "values": dimension.values,
        "buckets": "auto; override with bucket_overrides" if dimension.buckets else None,
    }


def _field(field: Any) -> dict[str, Any]:
    return {"key": field.key, "description": field.description, "kind": field.value_kind}


def _operators(catalog: CatalogResponse) -> dict[str, list[str]]:
    """Filter operators per value kind (taken from the entries themselves)."""
    return {item.value_kind: item.filter_ops for item in [*catalog.dimensions, *catalog.fields]}


def catalog_view(section: str = "all") -> dict[str, Any]:
    """The analytics catalogue, compact (``section``: measures | dimensions | fields | all)."""
    catalog = describe.build_catalog()
    parts: dict[str, Any] = {
        "measures": [_measure(m) for m in catalog.measures],
        "dimensions": [_dimension(d) for d in catalog.dimensions],
        "fields": [_field(f) for f in catalog.fields],
    }
    if section != "all":
        return {section: parts[section]}
    return {
        **parts,
        "operators_by_kind": _operators(catalog),
        "time_grains": catalog.time_grains,
        "date_presets": catalog.date_presets,
        "compare_modes": catalog.compare_modes,
        "limits": catalog.limits,
    }
