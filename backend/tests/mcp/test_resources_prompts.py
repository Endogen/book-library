"""Resources (read-only context documents) and prompts (workflows) a client can list and load."""

import json
import uuid
from typing import Any

import pytest
from fastapi import FastAPI
from mcp import Client
from mcp.shared.exceptions import MCPError

from tests.mcp.support import connect, text_block

PROMPTS = {
    "catalogue_new_books",
    "reading_recommendations",
    "collection_audit",
    "valuation_report",
    "draft_review",
    "fill_missing_summaries",
}


async def read_json(client: Client, uri: str) -> Any:
    contents = (await client.read_resource(uri)).contents
    assert contents[0].mime_type == "application/json"
    return json.loads(text_block(contents[0]))


async def test_static_resources_and_the_book_template_are_listed(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        resources = {str(r.uri) for r in (await client.list_resources()).resources}
        templates = {
            t.uri_template for t in (await client.list_resource_templates()).resource_templates
        }
    assert resources == {
        "codex://collection/summary",
        "codex://catalog/analytics",
        "codex://providers",
    }
    assert templates == {"codex://book/{id}"}


async def test_collection_summary_resource(app: FastAPI, token: str, library: dict) -> None:
    async with connect(app, token) as client:
        summary = await read_json(client, "codex://collection/summary")
    assert summary["total_books"] == len(library)
    assert "top_authors" in summary and "data_quality_score" in summary


async def test_book_resource_returns_the_full_record(
    app: FastAPI, token: str, library: dict
) -> None:
    book = library["Dune"]
    async with connect(app, token) as client:
        record = await read_json(client, f"codex://book/{book['id']}")
    assert record["title"] == "Dune"
    assert record["summary"].startswith("Politics")


async def test_book_resource_errors_are_actionable(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        for ident in (str(uuid.uuid4()), "nonsense"):
            with pytest.raises(MCPError) as caught:
                await client.read_resource(f"codex://book/{ident}")
            assert "search_books" in caught.value.error.message


async def test_catalog_and_providers_resources(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        catalog = await read_json(client, "codex://catalog/analytics")
        providers = await read_json(client, "codex://providers")
    measures = {m["key"] for m in catalog["measures"]}
    assert "books" in measures
    assert "spent" not in measures  # static resources are the visitor view: no owner-only entries
    assert {p["key"] for p in providers} >= {"openlibrary", "googlebooks"}


async def test_resources_need_a_token_in_the_default_mode(app: FastAPI) -> None:
    with pytest.raises(BaseException):  # noqa: B017 - the 401 arrives inside task groups
        async with connect(app) as client:
            await client.read_resource("codex://providers")


async def test_the_prompts_are_listed_with_arguments(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        prompts = {p.name: p for p in (await client.list_prompts()).prompts}
    assert set(prompts) == PROMPTS
    assert all(p.description for p in prompts.values())
    assert [a.name for a in prompts["reading_recommendations"].arguments or []] == [
        "count",
        "mood",
    ]
    assert [a.name for a in prompts["draft_review"].arguments or []] == ["book"]
    assert [a.required for a in prompts["draft_review"].arguments or []] == [True]
    assert [a.name for a in prompts["fill_missing_summaries"].arguments or []] == ["count"]


@pytest.mark.parametrize(
    ("name", "arguments", "must_mention"),
    [
        ("catalogue_new_books", {"source": "a box from the attic"}, ["attic", "batch_add_books"]),
        ("reading_recommendations", {"count": "3", "mood": "cosy"}, ["3 books", "cosy"]),
        ("collection_audit", {}, ["get_data_quality_report", "confirm"]),
        ("valuation_report", {"currency": "EUR"}, ["EUR", "analytics_query", "live_value"]),
        (
            "draft_review",
            {"book": "Dune"},
            ["Dune", "get_book", "readings", "quotes", "update_book", "public", "ask"],
        ),
        (
            "fill_missing_summaries",
            {"count": "10"},
            ["10 books", "is_null", "lookup_barcode", "update_book", "ASK"],
        ),
    ],
)
async def test_prompts_render_workflows_that_name_the_real_tools(
    app: FastAPI, token: str, name: str, arguments: dict, must_mention: list[str]
) -> None:
    async with connect(app, token) as client:
        rendered = await client.get_prompt(name, arguments)
        tools = {t.name for t in (await client.list_tools()).tools}
    text = text_block(rendered.messages[0].content)
    for word in must_mention:
        assert word in text, (name, word)
    mentioned = {w for w in tools if w in text}
    assert mentioned, name
