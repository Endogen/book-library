"""Filter trees: nesting, every operator, NULL semantics, and the /books filter bridge."""

from typing import Any

import httpx
import pytest

from tests.analytics.support import Q, added, query, set_dates, small_library


@pytest.fixture
async def library(auth: httpx.AsyncClient) -> dict[str, dict[str, Any]]:
    return await small_library(auth)


def rule(field: str, op: str, value: Any = None) -> dict[str, Any]:
    return {"field": field, "op": op, "value": value}


def group(op: str, *children: dict[str, Any]) -> dict[str, Any]:
    return {"op": op, "children": list(children)}


async def count(http: httpx.AsyncClient, tree: dict[str, Any], **extra: Any) -> int:
    if "field" in tree:
        tree = group("and", tree)
    result = await query(http, measures=["books"], filter=tree, **extra)
    return result["totals"]["books"]


async def test_nested_and_or_tree(auth: httpx.AsyncClient, library: Any) -> None:
    tree = group(
        "and",
        rule("language", "eq", "en"),
        group("or", rule("tag", "eq", "t1"), rule("rarity", "eq", "common")),
    )
    # A1 (en, t1), A2 (en, t1), A4 (en, common); A3 is German
    assert await count(auth, tree) == 3
    either = group("or", rule("tag", "in", ["t3"]), rule("author", "eq", "Y"))
    assert await count(auth, either) == 3  # A1 (t3), A2 (Y), A3 (Y)


async def test_empty_group_matches_everything(auth: httpx.AsyncClient, library: Any) -> None:
    assert await count(auth, group("or")) == 4
    assert await count(auth, group("and", group("or"))) == 4


@pytest.mark.parametrize(
    ("tree", "expected"),
    [
        (rule("publisher", "neq", "P1"), 2),  # NULL publisher (A3) counts as "not P1"
        (rule("tag", "nin", ["t1"]), 2),  # A3 (no tags) and A4
        (rule("tag", "neq", "t1"), 2),
        (rule("pages", "gt", 100), 2),
        (rule("pages", "gte", 100), 3),
        (rule("pages", "lt", 250), 1),
        (rule("pages", "lte", 250), 2),
        (rule("pages", "between", [100, 250]), 2),
        (rule("pages", "is_null"), 1),
        (rule("pages", "not_null"), 3),
        (rule("pages", "gte", 99.5), 3),  # fractional operand against an integer column
        (rule("author", "contains", "y"), 2),  # case-insensitive substring: A2, A3
        (rule("title", "contains", "A"), 4),
        (rule("tag", "is_null"), 1),
        (rule("category", "is_null"), 1),
        (rule("category", "not_null"), 3),
        (rule("rarity", "in", ["common", "rare"]), 3),
        (rule("rarity", "eq", "COMMON"), 2),  # enum values are case-insensitive
        (rule("rating", "gte", 4), 2),
        (rule("rating", "not_null"), 3),
        (rule("price", "lt", 25), 2),
        (rule("read_status", "eq", "read"), 2),
        (rule("has_barcode", "eq", False), 4),
        (rule("has_file", "eq", False), 4),
        (rule("signed", "neq", True), 4),
        (rule("language", "nin", ["en"]), 1),
    ],
)
async def test_operators(auth: httpx.AsyncClient, library: Any, tree: dict, expected: int) -> None:
    assert await count(auth, tree) == expected


async def test_date_dimension_filters_use_whole_days(
    auth: httpx.AsyncClient, library: dict[str, dict[str, Any]], session: Any
) -> None:
    await set_dates(session, library["A1"]["id"], created_at=added(2024, 1, 31))
    await set_dates(session, library["A2"]["id"], created_at=added(2024, 2, 1))
    inclusive = rule("added_at", "between", ["2024-01-31", "2024-02-01"])
    assert await count(auth, inclusive) == 2
    assert await count(auth, rule("added_at", "lte", "2024-01-31")) == 1
    assert await count(auth, rule("added_at", "gt", "2024-01-31")) == 3  # A2 + A3 + A4 (now)


async def test_book_id_filter(auth: httpx.AsyncClient, library: dict[str, dict[str, Any]]) -> None:
    ids = [library["A1"]["id"], library["A4"]["id"]]
    assert await count(auth, rule("id", "in", ids)) == 2


async def test_book_filters_follow_books_endpoint_semantics(
    auth: httpx.AsyncClient, library: Any
) -> None:
    both_tags = await query(auth, measures=["books"], book_filters={"tag": ["t1", "t2"]})
    assert both_tags["totals"]["books"] == 1  # repeated tag = ALL must match (A1)
    mixed = await query(
        auth, measures=["books"], book_filters={"read_status": ["read"], "rating_min": 4.5}
    )
    assert mixed["totals"]["books"] == 1  # A2
    combined = await query(
        auth,
        measures=["books"],
        book_filters={"language": ["en"]},
        filter=group("and", rule("tag", "eq", "t2")),
    )
    assert combined["totals"]["books"] == 2  # A1, A4
    searched = await query(auth, measures=["books"], book_filters={"q": "A2"})
    assert searched["totals"]["books"] >= 1


async def test_text_search_field(auth: httpx.AsyncClient, library: Any) -> None:
    assert await count(auth, rule("q", "contains", "A2")) >= 1
    response = await auth.post(Q, json={"filter": group("and", rule("q", "eq", "A2"))})
    assert response.status_code == 422
    assert "contains" in response.json()["error"]["message"]
