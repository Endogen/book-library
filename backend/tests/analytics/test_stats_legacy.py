"""Legacy /stats/overview, /stats/top, /stats/distribution on the four-book hand-made library."""

from typing import Any

import httpx

from tests.analytics.support import small_library

STATS = "/api/v1/stats"


async def get(client: httpx.AsyncClient, path: str, **params: Any) -> dict[str, Any]:
    response = await client.get(f"{STATS}/{path}", params=params)
    assert response.status_code == 200, response.text
    return response.json()


async def test_overview_of_an_empty_library_is_all_zeroes(anonymous: httpx.AsyncClient) -> None:
    body = await get(anonymous, "overview")
    assert body["total_books"] == 0
    assert body["authors"] == 0
    assert body["total_pages"] == 0
    assert body["avg_rating"] is None
    assert body["spent"] == 0.0


async def test_overview(auth: httpx.AsyncClient) -> None:
    await small_library(auth)
    assert await get(auth, "overview") == {
        "total_books": 4,
        "total_pages": 650,
        "authors": 2,
        "series": 0,
        "publishers": 2,
        "languages": 2,
        "rated_books": 3,
        "avg_rating": 4.0,
        "read_books": 2,
        "unread_books": 2,
        "spent": 60.0,
        "live_value": 0.0,
        "value_delta": 0.0,
        "files": 0,
    }


async def test_overview_accepts_the_books_filter_params(auth: httpx.AsyncClient) -> None:
    await small_library(auth)
    body = await get(auth, "overview", language="en", read_status="read")
    assert (body["total_books"], body["total_pages"], body["spent"]) == (2, 400, 40.0)
    assert body["authors"] == 2
    assert (await get(auth, "overview", author="Y", tag="t1"))["total_books"] == 1


async def test_top_defaults_to_authors_by_book_count(auth: httpx.AsyncClient) -> None:
    await small_library(auth)
    body = await get(auth, "top")
    assert (body["by"], body["measure"]) == ("author", "books")
    assert {(i["name"], i["value"]) for i in body["items"]} == {("X", 2), ("Y", 2)}


async def test_top_measures_dimensions_limit_and_filters(auth: httpx.AsyncClient) -> None:
    await small_library(auth)
    pages = await get(auth, "top", by="category", measure="pages")
    assert [(i["name"], i["value"]) for i in pages["items"]] == [("Fiction", 650), ("Classic", 300)]
    tags = await get(auth, "top", by="tag", limit=1)
    assert len(tags["items"]) == 1
    assert tags["items"][0]["value"] == 2
    english = await get(auth, "top", by="author", language="en")
    assert sorted((i["name"], i["value"]) for i in english["items"]) == [("X", 2), ("Y", 1)]
    nobody = await get(auth, "top", by="series")
    assert nobody["items"] == []  # books without a series are not a "series"


async def test_distribution(auth: httpx.AsyncClient) -> None:
    await small_library(auth)
    languages = await get(auth, "distribution", by="language")
    assert {(b["label"], b["value"]) for b in languages["buckets"]} == {("en", 3), ("de", 1)}
    spent = await get(auth, "distribution", by="read_status", measure="spent")
    assert {(b["label"], b["value"]) for b in spent["buckets"]} == {
        ("read", 40.0),
        ("unread", 20.0),
    }
    filtered = await get(auth, "distribution", by="language", read_status="read")
    assert [(b["label"], b["value"]) for b in filtered["buckets"]] == [("en", 2)]


async def test_distribution_over_time_fills_gaps(auth: httpx.AsyncClient) -> None:
    await small_library(auth)
    body = await get(auth, "distribution", by="added_at", time_grain="year")
    assert sum(b["value"] for b in body["buckets"]) == 4
    assert len(body["buckets"]) == 1  # all four were just added


async def test_unknown_dimension_or_measure_is_an_agent_friendly_422(
    anonymous: httpx.AsyncClient,
) -> None:
    for path, params in (
        ("top", {"by": "authr"}),
        ("top", {"measure": "bookz"}),
        ("distribution", {"by": "nope"}),
    ):
        response = await anonymous.get(f"{STATS}/{path}", params=params)
        assert response.status_code == 422, response.text
        assert response.json()["error"]["code"] == "invalid_query"
    didyou = await anonymous.get(f"{STATS}/top", params={"by": "authr"})
    assert "author" in didyou.text


async def test_limit_and_filter_params_are_validated(anonymous: httpx.AsyncClient) -> None:
    assert (await anonymous.get(f"{STATS}/top", params={"limit": 0})).status_code == 422
    assert (await anonymous.get(f"{STATS}/top", params={"limit": 101})).status_code == 422
    assert (await anonymous.get(f"{STATS}/overview", params={"rating_min": 9})).status_code == 422
    assert (await anonymous.get(f"{STATS}/overview", params={"bogus": 1})).status_code == 422
