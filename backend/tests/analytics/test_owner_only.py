"""Analytics reads stay public, but anything built from the owner's private data is owner-only.

A visitor gets 403 ``owner_only`` for a query that touches spend, purchase date, shop, shelf
location, loans or digital copies (and anything derived from them); the catalog flags those keys
so the UI can hide them; drill-down rows are redacted like the book list.
"""

from datetime import date, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.analytics.support import Q, set_dates
from tests.helpers import create_book

API = "/api/v1/analytics"
OWNER_ONLY_MEASURES = {
    "spent",
    "avg_price",
    "value_delta",
    "value_delta_pct",
    "files",
    "books_with_files",
}
OWNER_ONLY_DIMENSIONS = {"location", "shop", "price", "bought_at", "has_file", "on_loan"}
OWNER_ONLY_FIELDS = {"lent_to"}


def rule(field: str, op: str = "not_null", value: Any = None) -> dict[str, Any]:
    return {"op": "and", "children": [{"field": field, "op": op, "value": value}]}


@pytest.fixture
async def library(auth: httpx.AsyncClient, session: AsyncSession) -> None:
    today = date.today()
    for n in range(1, 9):
        book = await create_book(
            auth,
            title=f"B{n}",
            authors=["Pratchett"],
            categories=["Fiction"],
            buy_price=10 * n,
            location="Attic",
            lent_to="Bob",
            notes="private",
            page_count=100 * n,
            read_status="read",
        )
        await set_dates(
            session, book["id"], buy_date=today - timedelta(days=n), read_date=today, live_price=5
        )


def flagged(entries: list[dict[str, Any]]) -> set[str]:
    return {entry["key"] for entry in entries if entry["owner_only"]}


async def test_the_catalog_flags_owner_only_entries_for_everyone(
    anonymous: httpx.AsyncClient, auth: httpx.AsyncClient
) -> None:
    catalog = (await anonymous.get(f"{API}/catalog")).json()
    assert (await auth.get(f"{API}/catalog")).json() == catalog  # same flags for the owner
    assert flagged(catalog["measures"]) == OWNER_ONLY_MEASURES
    assert flagged(catalog["dimensions"]) == OWNER_ONLY_DIMENSIONS
    assert flagged(catalog["fields"]) == OWNER_ONLY_FIELDS
    for entry in [*catalog["measures"], *catalog["dimensions"], *catalog["fields"]]:
        assert isinstance(entry["owner_only"], bool)
    public = {m["key"] for m in catalog["measures"] if not m["owner_only"]}
    assert {"books", "pages", "live_value", "avg_rating"} <= public


VISITOR_REFUSED = [
    ({"measures": ["spent"]}, ["spent"]),
    ({"measures": ["books", "avg_price"]}, ["avg_price"]),
    ({"measures": ["value_delta_pct"]}, ["value_delta_pct"]),
    ({"measures": ["files"]}, ["files"]),
    ({"measures": ["books"], "dimensions": ["location"]}, ["location"]),
    ({"measures": ["books"], "dimensions": ["shop"]}, ["shop"]),
    ({"measures": ["books"], "dimensions": ["price"]}, ["price"]),
    ({"measures": ["books"], "dimensions": ["has_file"]}, ["has_file"]),
    (
        {"measures": ["books"], "dimensions": ["bought_at"], "date_field": "bought_at"},
        ["bought_at"],
    ),
    ({"measures": ["books"], "date_field": "bought_at", "date_range": "ytd"}, ["bought_at"]),
    ({"measures": ["books"], "filter": rule("lent_to")}, ["lent_to"]),
    ({"measures": ["books"], "filter": rule("location", "eq", "Attic")}, ["location"]),
    (
        {
            "measures": ["books"],
            "filter": {"op": "or", "children": [rule("author", "eq", "x"), rule("price")]},
        },
        ["price"],
    ),
    ({"measures": ["books"], "book_filters": {"price_min": 5}}, ["price"]),
    ({"measures": ["books"], "book_filters": {"has_file": True}}, ["has_file"]),
    ({"measures": ["spent", "books"], "dimensions": ["location"]}, ["location", "spent"]),
]


@pytest.mark.parametrize(("body", "keys"), VISITOR_REFUSED)
async def test_a_visitor_query_on_private_data_is_forbidden(
    anonymous: httpx.AsyncClient, auth: httpx.AsyncClient, library: None, body: dict, keys: list
) -> None:
    refused = await anonymous.post(Q, json=body)
    assert refused.status_code == 403, refused.text
    error = refused.json()["error"]
    assert error["code"] == "owner_only"
    assert error["details"]["fields"] == keys
    assert all(key in error["message"] for key in keys)
    assert (await auth.post(Q, json=body)).status_code == 200  # the owner may ask everything


async def test_a_visitor_can_still_ask_public_questions(
    anonymous: httpx.AsyncClient, library: None
) -> None:
    body = {
        "measures": ["books", "pages", "live_value", "avg_rating", "pages_read"],
        "dimensions": ["author", "finished_at"],
        "date_range": "ytd",
        "date_field": "finished_at",
        "filter": rule("author", "eq", "Pratchett"),
        "book_filters": {"read_status": ["read"]},
    }
    result = await anonymous.post(Q, json=body)
    assert result.status_code == 200, result.text
    assert result.json()["totals"]["live_value"] == 40


async def test_invalid_keys_stay_422_for_a_visitor(anonymous: httpx.AsyncClient) -> None:
    refused = await anonymous.post(Q, json={"measures": ["bookz"]})
    assert refused.status_code == 422
    assert refused.json()["error"]["code"] == "invalid_query"


async def test_a_cached_owner_answer_is_not_served_to_a_visitor(
    anonymous: httpx.AsyncClient, auth: httpx.AsyncClient, library: None
) -> None:
    body = {"measures": ["spent"]}
    assert (await auth.post(Q, json=body)).json()["totals"]["spent"] == 360
    assert (await anonymous.post(Q, json=body)).status_code == 403


DRILL_REFUSED = [
    {"filter": rule("has_file", "eq", True)},
    {"filter": rule("lent_to")},
    {"book_filters": {"price_max": 100}},
    {"sort": "price"},
    {"sort": "-price"},
    {"date_field": "bought_at", "date_range": "all"},
]


@pytest.mark.parametrize("body", DRILL_REFUSED)
async def test_drill_down_refuses_private_filters_and_sorts_for_a_visitor(
    anonymous: httpx.AsyncClient, auth: httpx.AsyncClient, library: None, body: dict
) -> None:
    refused = await anonymous.post(f"{API}/books", json=body)
    assert refused.status_code == 403, refused.text
    assert refused.json()["error"]["code"] == "owner_only"
    assert (await auth.post(f"{API}/books", json=body)).status_code == 200


async def test_drill_down_rows_are_redacted_like_the_book_list(
    anonymous: httpx.AsyncClient, auth: httpx.AsyncClient, library: None
) -> None:
    visitor = (await anonymous.post(f"{API}/books", json={})).json()
    assert visitor["total"] == 8
    for item in visitor["items"]:
        assert item["buy_price"] is None and item["has_file"] is False
    owner = (await auth.post(f"{API}/books", json={})).json()
    assert sorted(i["buy_price"] for i in owner["items"]) == [10, 20, 30, 40, 50, 60, 70, 80]


async def test_insights_for_a_visitor_leave_out_everything_built_on_private_data(
    anonymous: httpx.AsyncClient, auth: httpx.AsyncClient, library: None
) -> None:
    owner = {
        i["id"] for i in (await auth.get(f"{API}/insights", params={"limit": 50})).json()["items"]
    }
    visitor = (await anonymous.get(f"{API}/insights", params={"limit": 50})).json()["items"]
    assert "value.growth" in owner
    seen = {i["id"] for i in visitor}
    assert seen and seen < owner
    assert not {"value.growth", "spend.trend", "digital.coverage", "health.missing_price"} & seen
    text = " ".join(i["text"] for i in visitor)
    assert "purchase" not in text and "spent" not in text.lower()


async def test_health_for_a_visitor_has_no_check_on_private_fields(
    anonymous: httpx.AsyncClient, auth: httpx.AsyncClient, library: None
) -> None:
    owner = (await auth.get(f"{API}/health")).json()
    visitor = (await anonymous.get(f"{API}/health")).json()
    keys = {c["key"] for c in visitor["checks"]}
    assert "missing_price" in {c["key"] for c in owner["checks"]}
    assert "missing_price" not in keys
    assert keys == {c["key"] for c in owner["checks"]} - {"missing_price"}
    assert visitor["total_books"] == 8


async def test_goals_for_a_visitor_show_reading_but_not_buying(
    anonymous: httpx.AsyncClient, auth: httpx.AsyncClient, library: None
) -> None:
    target = {"reading_target": 5, "buying_target": 10, "buying_budget": 100}
    assert (await auth.put(f"{API}/goals", json=target)).status_code == 200
    owner = (await auth.get(f"{API}/goals")).json()
    assert owner["buying_spend"] is not None and owner["buying_budget"] == 100
    visitor = (await anonymous.get(f"{API}/goals")).json()
    assert visitor["reading_target"] == 5 and visitor["reading"]["done"] == 8
    for field in ("buying_target", "buying_budget", "buying_count", "buying_spend"):
        assert visitor[field] is None, field


async def test_dashboards_stay_public_to_read(anonymous: httpx.AsyncClient) -> None:
    assert (await anonymous.get("/api/v1/dashboards")).status_code == 200
