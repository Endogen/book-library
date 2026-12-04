"""Read-only summaries an agent starts from: the collection overview and the query catalogue."""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from booklib.mcp.runtime import McpRuntime
from booklib.schemas.analytics import (
    AnalyticsQuery,
    CatalogResponse,
    DimensionInfo,
    FieldInfo,
    SortSpec,
)
from booklib.services import site_settings
from booklib.services.analytics import describe, engine, health
from booklib.services.viewer import Viewer

TOP_N = 5
RANKINGS = {
    "by_read_status": ("read_status", 10),
    "top_authors": ("author", TOP_N),
    "top_categories": ("category", TOP_N),
    "top_tags": ("tag", TOP_N),
    "languages": ("language", TOP_N),
}
# overview field -> analytics measure. The second group is the owner's private data.
PUBLIC_TOTALS = {
    "total_books": "books",
    "total_pages": "pages",
    "distinct_authors": "authors_distinct",
    "series": "series_distinct",
    "read": "books_read",
    "unread": "unread_books",
    "average_rating": "avg_rating",
    "live_value": "live_value",
}
OWNER_TOTALS = {
    "money_spent": "spent",
    "value_change": "value_delta",
    "books_with_digital_copies": "books_with_files",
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


async def _totals(session: AsyncSession, viewer: Viewer) -> dict[str, Any]:
    fields = {**PUBLIC_TOTALS, **(OWNER_TOTALS if viewer.is_owner else {})}
    query = AnalyticsQuery(measures=list(fields.values()))
    totals = (await engine.run_query(session, query)).totals
    # a book count of nothing is 0; only the average rating has no sensible zero
    return {
        name: totals[key] if key == "avg_rating" else totals[key] or 0
        for name, key in fields.items()
    }


async def collection_overview(rt: McpRuntime, viewer: Viewer) -> dict[str, Any]:
    """Totals, reading state, top authors / categories / tags and the data-quality score.
    Money spent, value change and digital copies are the owner's: visitors do not get them."""
    async with rt.session() as session:
        totals = await _totals(session, viewer)
        currency = (await site_settings.get_site_settings(session)).currency
        rankings = {
            name: await _ranking(rt, session, dimension, limit)
            for name, (dimension, limit) in RANKINGS.items()
        }
        score = (await health.report(session, viewer)).score
    return {
        **totals,
        "currency": currency,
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
    entries: list[DimensionInfo | FieldInfo] = [*catalog.dimensions, *catalog.fields]
    return {item.value_kind: item.filter_ops for item in entries}


def catalog_view(viewer: Viewer, section: str = "all") -> dict[str, Any]:
    """The analytics catalogue, compact (``section``: measures | dimensions | fields | all).
    Visitors do not get the owner-only entries (they could not use them anyway)."""
    catalog = describe.build_catalog()

    def shown(entries: list[Any]) -> list[Any]:
        return [e for e in entries if viewer.is_owner or not e.owner_only]

    parts: dict[str, Any] = {
        "measures": [_measure(m) for m in shown(catalog.measures)],
        "dimensions": [_dimension(d) for d in shown(catalog.dimensions)],
        "fields": [_field(f) for f in shown(catalog.fields)],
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
