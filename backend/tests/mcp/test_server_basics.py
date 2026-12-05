"""Discovery: what a client sees when it connects."""

import pytest
from fastapi import FastAPI
from jsonschema import Draft202012Validator

from tests.mcp.support import connect

EXPECTED_TOOLS = {
    "search_books",
    "get_book",
    "add_book",
    "add_book_by_barcode",
    "batch_add_books_by_barcode",
    "lookup_barcode",
    "lookup_text",
    "add_book_from_candidate",
    "update_book",
    "delete_book",
    "add_tags",
    "remove_tags",
    "set_categories",
    "set_reading_status",
    "rate_book",
    "refresh_live_price",
    "list_providers",
    "list_facets",
    "find_duplicates",
    "collection_overview",
    "analytics_catalog",
    "analytics_query",
    "get_insights",
    "get_data_quality_report",
    "get_goals",
    "export_collection",
    "import_books_from_csv_text",
    "list_wishlist",
    "add_to_wishlist",
    "update_wishlist_item",
    "remove_from_wishlist",
    "mark_wishlist_item_bought",
    "add_reading",
    "lend_book",
    "return_book",
    "list_loans",
    "add_quote",
    "search_quotes",
}


@pytest.mark.parametrize("mode", ["legacy", "auto"])
async def test_both_protocol_generations_connect_and_list_the_tools(
    app: FastAPI, token: str, mode: str
) -> None:
    async with connect(app, token, mode=mode) as client:
        names = {tool.name for tool in (await client.list_tools()).tools}
    assert names == EXPECTED_TOOLS


async def test_every_tool_is_documented_annotated_and_has_a_valid_schema(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        tools = (await client.list_tools()).tools
    for tool in tools:
        assert tool.description and len(tool.description) > 80, tool.name
        Draft202012Validator.check_schema(tool.input_schema)
        hints = tool.annotations
        assert hints is not None, tool.name
        assert hints.read_only_hint is not None, tool.name
        assert hints.destructive_hint is not None, tool.name
        assert hints.idempotent_hint is not None, tool.name
        assert hints.title, tool.name
        for name, spec in tool.input_schema.get("properties", {}).items():
            assert spec.get("description") or "$ref" in spec or "anyOf" in spec, (tool.name, name)
