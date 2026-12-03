"""Overview, the query language, insights, data quality and goals through the tools."""

import pytest
from fastapi import FastAPI

from tests.conftest import client_for
from tests.mcp.support import call, connect, payload, text_of


async def test_overview_summarises_an_empty_library(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        view = payload(await call(client, "collection_overview"))
    assert view["total_books"] == 0
    assert view["summary"].startswith("0 books")


async def test_overview_on_the_sample_library(app: FastAPI, token: str, library: dict) -> None:
    async with connect(app, token) as client:
        view = payload(await call(client, "collection_overview"))
    assert view["total_books"] == len(library)
    assert view["read"] == 3
    assert view["unread"] == 2
    assert next(iter(view["top_authors"])) == "J.R.R. Tolkien"


async def test_analytics_query_groups_and_totals(app: FastAPI, token: str, library: dict) -> None:
    async with connect(app, token) as client:
        result = payload(
            await call(
                client,
                "analytics_query",
                measures=["books", "avg_rating"],
                dimensions=["read_status"],
                sort=[{"by": "books", "dir": "desc"}],
            )
        )
    rows = {row["read_status"]: row["books"] for row in result["rows"]}
    assert rows["read"] == 3
    assert result["totals"]["books"] == len(library)
    assert [c["key"] for c in result["columns"]][:1] == ["read_status"]
    assert result["meta"]["row_count"] == len(result["rows"])
    assert "rows" in result["summary"] and "books=" in result["summary"]


async def test_analytics_query_filters_by_book_filters_and_tree(
    app: FastAPI, token: str, library: dict
) -> None:
    tree = {"op": "and", "children": [{"field": "rating", "op": "gte", "value": 4.5}]}
    async with connect(app, token) as client:
        by_author = payload(
            await call(
                client,
                "analytics_query",
                measures=["books"],
                book_filters={"author": ["J.R.R. Tolkien"]},
            )
        )
        by_tree = payload(await call(client, "analytics_query", measures=["books"], filter=tree))
    assert by_author["totals"]["books"] == 2
    assert by_tree["totals"]["books"] == 3


async def test_analytics_query_with_a_time_dimension_and_comparison(
    app: FastAPI, token: str, library: dict
) -> None:
    async with connect(app, token) as client:
        result = payload(
            await call(
                client,
                "analytics_query",
                measures=["books"],
                dimensions=["added_at"],
                time_grain="month",
                date_range="last_12m",
                compare="previous_period",
            )
        )
    assert result["comparison"]["delta"]["books"]
    assert result["meta"]["date_range"]


@pytest.mark.parametrize(
    ("arguments", "mentions"),
    [
        ({"measures": ["bookz"]}, "bookz"),
        ({"measures": ["books"], "dimensions": ["authr"]}, "authr"),
        (
            {
                "measures": ["books"],
                "filter": {"op": "and", "children": [{"field": "nope", "op": "eq", "value": 1}]},
            },
            "nope",
        ),
    ],
)
async def test_a_bad_query_explains_the_fix_with_examples(
    app: FastAPI, token: str, arguments: dict, mentions: str
) -> None:
    async with connect(app, token) as client:
        result = await call(client, "analytics_query", **arguments)
    message = text_of(result)
    assert result.is_error
    assert mentions in message
    assert "analytics_catalog" in message
    assert "Example 1" in message  # worked examples ride along


async def test_the_query_tool_documents_itself_with_examples(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        tools = {t.name: t for t in (await client.list_tools()).tools}
    description = tools["analytics_query"].description or ""
    assert "Example 1" in description
    assert "book_filters" in description and "date_range" in description


async def test_catalog_lists_measures_dimensions_and_sections(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        everything = payload(await call(client, "analytics_catalog"))
        measures = payload(await call(client, "analytics_catalog", section="measures"))
    keys = {m["key"] for m in everything["measures"]}
    assert {"books", "pages", "avg_rating", "spent", "live_value"} <= keys
    assert {d["key"] for d in everything["dimensions"]} >= {"author", "category", "tag"}
    assert "dimensions" not in measures


async def test_insights_and_their_drilldown_filters(
    app: FastAPI, token: str, library: dict
) -> None:
    async with connect(app, token) as client:
        found = payload(await call(client, "get_insights", limit=5))
        drill = next((i["filter"] for i in found["insights"] if i.get("filter")), None)
        listed = payload(await call(client, "search_books", filter=drill)) if drill else None
    assert found["total_books"] == len(library)
    assert 0 < len(found["insights"]) <= 5
    if listed is not None:
        assert listed["total"] >= 1


async def test_data_quality_report_lists_findings_with_a_listing_filter(
    app: FastAPI, token: str, library: dict
) -> None:
    async with connect(app, token) as client:
        report = payload(await call(client, "get_data_quality_report"))
        everything = payload(await call(client, "get_data_quality_report", only_problems=False))
        cover = next(c for c in report["checks"] if c["key"] == "missing_cover")
        missing = payload(await call(client, "search_books", filter=cover["filter"]))
    assert 0 <= report["score"] <= 100
    assert all(c["count"] for c in report["checks"])
    assert len(everything["checks"]) > len(report["checks"]) or len(report["checks"]) > 5
    assert missing["total"] == cover["count"] == len(library)


async def test_goals_without_targets_say_none_are_set(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        goals = payload(await call(client, "get_goals"))
        other_year = payload(await call(client, "get_goals", year=2020))
    assert "none set" in goals["summary"]
    assert other_year["year"] == 2020


async def test_mcp_and_rest_share_one_result_cache(app: FastAPI, token: str, library: dict) -> None:
    body = {"measures": ["books"], "dimensions": ["read_status"], "limit": 100}
    async with client_for(app) as http:
        first = (await http.post("/api/v1/analytics/query", json=body)).json()
    assert first["meta"]["cached"] is False
    async with connect(app, token) as client:
        again = payload(await call(client, "analytics_query", **body))
    assert again["meta"]["cached"] is True
