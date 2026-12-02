"""POST /analytics/books and the drill filter that every result row carries."""

from datetime import date
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.analytics.support import added, query, set_dates
from tests.helpers import create_book, create_library

BOOKS = "/api/v1/analytics/books"


@pytest.fixture
async def library(auth: httpx.AsyncClient, session: AsyncSession) -> dict[str, dict[str, Any]]:
    books = await create_library(auth)
    dated = {
        "The Hobbit": (
            added(2023, 11, 5),
            date(2023, 11, 1),
            date(2023, 12, 3),
            date(2023, 11, 20),
        ),
        "Dune": (added(2024, 2, 10), date(2024, 2, 2), None, None),
        "Neuromancer": (added(2024, 2, 20), None, None, None),
    }
    for title, (created, bought, started, finished) in dated.items():
        await set_dates(
            session,
            books[title]["id"],
            created_at=created,
            buy_date=bought,
            started_date=started,
            read_date=finished,
        )
    await create_book(
        auth, title="Located", location="Shelf A1", series_name="Saga", bought_at="Shop"
    )
    return books


async def test_drill_down_returns_summaries_publicly(
    anonymous: httpx.AsyncClient, library: Any
) -> None:
    response = await anonymous.post(
        BOOKS, json={"filter": {"children": [{"field": "tag", "op": "eq", "value": "scifi"}]}}
    )
    assert response.status_code == 200
    page = response.json()
    assert page["total"] == 2
    assert sorted(i["title"] for i in page["items"]) == ["Dune", "Neuromancer"]
    assert {"id", "title", "authors", "has_file", "read_status"} <= set(page["items"][0])
    assert page["limit"] == 50
    assert page["offset"] == 0


async def test_sort_and_pagination(auth: httpx.AsyncClient, library: Any) -> None:
    first = (await auth.post(BOOKS, json={"sort": "-pages", "limit": 2})).json()
    assert [i["title"] for i in first["items"]] == ["Dune", "The Fellowship of the Ring"]
    assert first["total"] == 8
    second = (await auth.post(BOOKS, json={"sort": "-pages", "limit": 2, "offset": 2})).json()
    assert [i["title"] for i in second["items"]] == ["Good Omens", "The Hobbit"]


async def test_date_range_applies_to_the_chosen_field(
    auth: httpx.AsyncClient, library: Any
) -> None:
    body = {"date_field": "added_at", "date_range": {"from": "2024-02-01", "to": "2024-02-29"}}
    page = (await auth.post(BOOKS, json=body)).json()
    assert sorted(i["title"] for i in page["items"]) == ["Dune", "Neuromancer"]


async def test_invalid_filters_are_rejected_like_in_query(auth: httpx.AsyncClient) -> None:
    body = {"filter": {"children": [{"field": "tagg", "op": "eq", "value": "x"}]}}
    response = await auth.post(BOOKS, json=body)
    assert response.status_code == 422
    assert "did you mean 'tag'?" in response.json()["error"]["message"]
    assert (await auth.post(BOOKS, json={"sort": "bogus"})).status_code == 422
    assert (await auth.post(BOOKS, json={"limit": 500})).status_code == 422


BOOK_FILTER_CASES = [
    {"author": ["J.R.R. Tolkien"]},
    {"tag": ["fantasy", "classic"]},
    {"category": ["Fiction"], "read_status": ["read"]},
    {"rating_min": 4},
    {"pages_min": 300, "pages_max": 500},
    {"year_min": 1950, "year_max": 1990},
    {"price_min": 10, "price_max": 100},
    {"has_file": False},
    {"signed": True},
    {"first_edition": True},
    {"rarity": ["rare", "legendary"]},
    {"binding": ["paperback", "ebook"]},
    {"language": ["de"]},
    {"condition": ["very_good"]},
    {"q": "tolkien"},
    {"q": "dune", "tag": ["scifi"]},
]


@pytest.mark.parametrize("params", BOOK_FILTER_CASES, ids=lambda p: "+".join(p))
async def test_book_filters_select_exactly_what_the_books_endpoint_selects(
    auth: httpx.AsyncClient, library: Any, params: dict[str, Any]
) -> None:
    listing = (
        await auth.get("/api/v1/books", params={**params, "sort": "title", "limit": 200})
    ).json()
    drill = (
        await auth.post(BOOKS, json={"book_filters": params, "sort": "title", "limit": 200})
    ).json()
    assert drill["total"] == listing["total"]
    assert [i["id"] for i in drill["items"]] == [i["id"] for i in listing["items"]]
    counted = await query(auth, measures=["books"], book_filters=params)
    assert counted["totals"]["books"] == listing["total"]


DIMENSIONS = [
    "author", "category", "tag", "series", "publisher", "language", "location", "shop",
    "binding", "rarity", "condition", "read_status", "rating", "pages", "price",
    "published_year", "published_decade", "added_at", "bought_at", "started_at",
    "finished_at", "added_weekday", "added_month", "finished_month", "signed",
    "first_edition", "has_cover", "has_file", "has_barcode",
]  # fmt: skip


@pytest.mark.parametrize("dimension", DIMENSIONS)
async def test_every_row_drill_filter_selects_exactly_that_rows_books(
    auth: httpx.AsyncClient, library: Any, dimension: str
) -> None:
    result = await query(auth, measures=["books"], dimensions=[dimension])
    assert result["rows"], dimension
    assert len(result["drill"]) == len(result["rows"])
    for row, drill in zip(result["rows"], result["drill"], strict=True):
        page = (await auth.post(BOOKS, json={"filter": drill, "limit": 200})).json()
        assert page["total"] == row["books"], (dimension, row, drill)


async def test_drill_filters_compose_with_the_query_filter(
    auth: httpx.AsyncClient, library: Any
) -> None:
    scope = {"children": [{"field": "language", "op": "eq", "value": "en"}]}
    result = await query(auth, measures=["books"], dimensions=["tag"], filter=scope)
    fantasy = next(i for i, r in enumerate(result["rows"]) if r["tag"] == "classic")
    body = {"filter": {"op": "and", "children": [scope, result["drill"][fantasy]]}, "limit": 200}
    page = (await auth.post(BOOKS, json=body)).json()
    assert page["total"] == result["rows"][fantasy]["books"] == 2  # Hobbit + Fellowship (en)
