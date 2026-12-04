"""Anonymous MCP callers (open mode) are visitors: private data is redacted or refused."""

import json

from fastapi import FastAPI

from tests.conftest import ADMIN_PASSWORD, client_for
from tests.helpers import create_book
from tests.mcp.conftest import AppFactory, new_token
from tests.mcp.support import call, connect, expect_error, payload, text_block, text_of

PRIVATE_TEXT = ("gift from Anna", "Attic box 3", "Hugendubel")
PRIVATE_KEYS = {"buy_price", "buy_date", "bought_at", "notes", "lent_to", "location"}


async def stocked(app: FastAPI) -> dict:
    """The owner (through REST with a session) adds one fully described book."""
    async with client_for(app) as http:
        await http.post("/api/v1/auth/login", json={"password": ADMIN_PASSWORD})
        return await create_book(
            http,
            title="Secret Dune",
            authors=["Frank Herbert"],
            condition="good",
            buy_price=12.5,
            buy_currency="EUR",
            buy_date="2024-05-01",
            bought_at="Hugendubel",
            notes="gift from Anna",
            lent_to="Bob",
            location="Attic box 3",
        )


async def test_an_anonymous_caller_gets_redacted_books(make_app: AppFactory) -> None:
    async with make_app(mcp_require_token=False) as app:
        book = await stocked(app)
        async with connect(app) as client:
            found = payload(await call(client, "search_books"))
            single = payload(await call(client, "get_book", book_id=book["id"]))
            resource = await client.read_resource(f"codex://book/{book['id']}")
    listed = found["items"][0]
    assert not PRIVATE_KEYS & listed.keys() and listed["has_file"] is False
    assert listed["condition"] == "good" and listed["buy_currency"] == "EUR"
    assert not PRIVATE_KEYS & single["book"].keys()
    assert single["book"]["condition"] == "good"
    document = json.loads(text_block(resource.contents[0]))
    assert not PRIVATE_KEYS & document.keys()
    for text in PRIVATE_TEXT:
        assert text not in json.dumps([found, single, document])


async def test_a_token_holder_gets_the_whole_record(make_app: AppFactory) -> None:
    async with make_app(mcp_require_token=False) as app:
        book = await stocked(app)
        _, plaintext = await new_token(app)
        async with connect(app, plaintext) as client:
            found = payload(await call(client, "search_books"))
            single = payload(await call(client, "get_book", book_id=book["id"]))
            resource = await client.read_resource(f"codex://book/{book['id']}")
    assert found["items"][0]["buy_price"] == 12.5
    assert single["book"]["notes"] == "gift from Anna"
    assert json.loads(text_block(resource.contents[0]))["location"] == "Attic box 3"


async def test_an_anonymous_caller_cannot_filter_by_private_fields(make_app: AppFactory) -> None:
    async with make_app(mcp_require_token=False) as app:
        await stocked(app)
        async with connect(app) as client:
            for args in (
                {"price_min": 1},
                {"has_file": True},
                {"sort": "price"},
                {"filter": {"op": "and", "children": [{"field": "lent_to", "op": "not_null"}]}},
            ):
                result = await call(client, "search_books", **args)
                assert result.is_error, args
                assert "owner" in text_of(result).lower(), args
            assert payload(await call(client, "search_books", condition="good"))["total"] == 1


async def test_an_anonymous_caller_cannot_query_private_analytics(make_app: AppFactory) -> None:
    async with make_app(mcp_require_token=False) as app:
        await stocked(app)
        async with connect(app) as client:
            for args in (
                {"measures": ["spent"]},
                {"measures": ["books"], "dimensions": ["location"]},
                {"measures": ["books"], "book_filters": {"price_max": 99}},
            ):
                result = await call(client, "analytics_query", **args)
                assert result.is_error, args
                assert "owner" in text_of(result).lower(), args
            assert payload(await call(client, "analytics_query", measures=["books"]))
        _, plaintext = await new_token(app)
        async with connect(app, plaintext) as client:
            spent = payload(await call(client, "analytics_query", measures=["spent"]))
    assert spent["totals"]["spent"] == 12.5


async def test_the_catalog_and_overview_hide_private_entries_from_anonymous_callers(
    make_app: AppFactory,
) -> None:
    async with make_app(mcp_require_token=False) as app:
        await stocked(app)
        async with connect(app) as anonymous:
            catalog = payload(await call(anonymous, "analytics_catalog"))
            overview = payload(await call(anonymous, "collection_overview"))
            resource = await anonymous.read_resource("codex://catalog/analytics")
            summary = await anonymous.read_resource("codex://collection/summary")
        _, plaintext = await new_token(app)
        async with connect(app, plaintext) as owner:
            full = payload(await call(owner, "analytics_catalog"))
            owner_overview = payload(await call(owner, "collection_overview"))
    keys = {m["key"] for m in catalog["measures"]}
    assert not {"spent", "avg_price", "value_delta", "files"} & keys and "books" in keys
    assert "location" not in {d["key"] for d in catalog["dimensions"]}
    assert "lent_to" not in {f["key"] for f in catalog["fields"]}
    assert "spent" in {m["key"] for m in full["measures"]}
    assert "spent" not in text_block(resource.contents[0])
    for private in ("money_spent", "value_change", "books_with_digital_copies"):
        assert private not in overview and private not in text_block(summary.contents[0])
        assert private in owner_overview


async def test_goals_and_insights_for_anonymous_callers_leave_out_spending(
    make_app: AppFactory,
) -> None:
    async with make_app(mcp_require_token=False) as app:
        await stocked(app)
        async with connect(app) as client:
            goals = payload(await call(client, "get_goals"))
            insights = payload(await call(client, "get_insights"))
    assert "buying_spend" not in goals and "buying_budget" not in goals
    assert not [i for i in insights["insights"] if i["id"] in ("spend.trend", "value.growth")]


async def test_export_still_needs_a_token(make_app: AppFactory) -> None:
    async with make_app(mcp_require_token=False) as app, connect(app) as client:
        error = await expect_error(call(client, "export_collection"))
    assert error.error.code == -32001
