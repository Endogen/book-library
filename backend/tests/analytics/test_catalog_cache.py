"""GET /analytics/catalog (self-description), result cache invalidation, query budget."""

from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.schemas.analytics import AnalyticsQuery, QueryResult
from booklib.services.analytics import cache, engine
from tests.analytics.support import query, small_library
from tests.helpers import PDF_BYTES, create_book

CATALOG = "/api/v1/analytics/catalog"

REQUIRED_MEASURES = {
    "books",
    "pages",
    "authors_distinct",
    "avg_rating",
    "rated_books",
    "avg_pages",
    "spent",
    "avg_price",
    "live_value",
    "value_delta",
    "value_delta_pct",
    "read_pct",
    "completion_rate",
    "files",
    "pages_read",
    "books_read",
    "signed",
    "first_editions",
}
REQUIRED_DIMENSIONS = {
    "author",
    "category",
    "tag",
    "series",
    "publisher",
    "language",
    "binding",
    "rarity",
    "condition",
    "read_status",
    "rating",
    "pages",
    "price",
    "published_year",
    "published_decade",
    "added_at",
    "bought_at",
    "started_at",
    "finished_at",
    "location",
    "signed",
    "first_edition",
    "has_cover",
    "has_file",
    "has_barcode",
}


async def test_catalog_is_public_and_complete(anonymous: httpx.AsyncClient) -> None:
    response = await anonymous.get(CATALOG)
    assert response.status_code == 200
    catalog = response.json()
    assert {m["key"] for m in catalog["measures"]} >= REQUIRED_MEASURES
    assert {d["key"] for d in catalog["dimensions"]} >= REQUIRED_DIMENSIONS
    measure = next(m for m in catalog["measures"] if m["key"] == "avg_rating")
    assert set(measure) == {
        "key",
        "label",
        "description",
        "unit",
        "format",
        "additive",
        "polarity",
        "requires",
        "owner_only",
    }
    assert measure["additive"] is False
    assert catalog["time_grains"] == ["day", "week", "month", "quarter", "year"]
    assert catalog["limits"]["max_rows"] == 1000
    assert set(catalog["widget_types"]) >= {"kpi", "bar", "pivot", "insight", "text"}
    assert catalog["widget_types"]["kpi"]["measures"] == [1, 1]


async def test_catalog_describes_dimension_kinds(anonymous: httpx.AsyncClient) -> None:
    dims = {d["key"]: d for d in (await anonymous.get(CATALOG)).json()["dimensions"]}
    assert dims["tag"]["type"] == "multi_value"
    assert dims["added_at"]["type"] == "temporal"
    assert dims["added_at"]["time_grains"] == ["day", "week", "month", "quarter", "year"]
    assert dims["pages"]["type"] == "numeric"
    assert dims["pages"]["buckets"]["mode"] == "auto"
    rating = dims["rating"]["buckets"]
    assert (rating["mode"], rating["step"], rating["overridable"]) == ("fixed", 0.5, True)
    assert dims["rarity"]["values"][:2] == ["common", "uncommon"]
    assert "contains" in dims["author"]["filter_ops"]
    assert "gt" not in dims["author"]["filter_ops"]
    assert dims["has_file"]["filter_ops"] == ["eq", "neq"]


async def test_every_catalog_measure_and_dimension_actually_runs(
    auth: httpx.AsyncClient,
) -> None:
    await small_library(auth)
    catalog = (await auth.get(CATALOG)).json()
    for measure in catalog["measures"]:
        result = await query(auth, measures=[measure["key"]])
        assert measure["key"] in result["totals"]
    for dimension in catalog["dimensions"]:
        result = await query(auth, measures=["books"], dimensions=[dimension["key"]])
        assert result["totals"]["books"] == 4, dimension["key"]
    for field in catalog["fields"]:
        assert field["filter_ops"], field["key"]


# ------------------------------------------------------------------------------ cache


async def books_total(http: httpx.AsyncClient) -> dict[str, Any]:
    return await query(http, measures=["books", "pages"])


async def test_identical_queries_are_served_from_cache(auth: httpx.AsyncClient) -> None:
    await small_library(auth)
    first = await books_total(auth)
    second = await books_total(auth)
    assert first["meta"]["cached"] is False
    assert second["meta"]["cached"] is True
    assert second["totals"] == first["totals"]
    other = await query(auth, measures=["books"])
    assert other["meta"]["cached"] is False  # different query, different key


@pytest.mark.parametrize("change", ["create", "update", "delete", "file"])
async def test_cache_invalidates_when_data_changes(auth: httpx.AsyncClient, change: str) -> None:
    books = await small_library(auth)
    files_query = {"measures": ["books", "pages", "avg_rating", "files"]}
    before = await query(auth, **files_query)
    assert (await query(auth, **files_query))["meta"]["cached"] is True
    target = books["A2"]["id"]
    if change == "create":
        await create_book(auth, title="New", page_count=50)
    elif change == "update":
        await auth.patch(f"/api/v1/books/{target}", json={"page_count": 301, "rating": 1})
    elif change == "delete":
        await auth.delete(f"/api/v1/books/{target}")
    else:
        upload = await auth.post(
            f"/api/v1/books/{target}/files", files={"file": ("a.pdf", PDF_BYTES, "application/pdf")}
        )
        assert upload.status_code == 201
    after = await query(auth, **files_query)
    assert after["meta"]["cached"] is False
    assert after["totals"] != before["totals"]
    assert (await query(auth, **files_query))["meta"]["cached"] is True


async def test_moving_a_file_to_another_book_invalidates_the_cache(auth: httpx.AsyncClient) -> None:
    books = await small_library(auth)
    pdf = {"file": ("a.pdf", PDF_BYTES, "application/pdf")}
    url = "/api/v1/books/{}/files"
    first = (await auth.post(url.format(books["A2"]["id"]), files=pdf)).json()
    by_book = {"measures": ["files"], "dimensions": ["has_file"], "sort": [{"by": "has_file"}]}
    await query(auth, **by_book)
    assert (await query(auth, **by_book))["meta"]["cached"] is True
    assert (await auth.delete(f"/api/v1/files/{first['id']}")).status_code == 204
    second = await auth.post(url.format(books["A3"]["id"]), files=pdf)  # same counts as before
    assert second.status_code == 201
    assert (await query(auth, **by_book))["meta"]["cached"] is False


def tagged(tag: str) -> QueryResult:
    """A distinguishable stand-in result: the cache never looks inside, so one field is enough."""
    partial: dict[str, Any] = {"rows": [{"tag": tag}]}
    return QueryResult.model_construct(**partial)


async def test_a_slow_result_is_not_stored_under_a_newer_data_version(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    store = cache.ResultCache()
    versions = iter([("v1",), ("v2",), ("v2",)])

    async def data_version(session: AsyncSession) -> tuple[str, ...]:
        return next(versions)

    new, old = tagged("new"), tagged("old")
    started: list[bool] = []

    async def run_query(
        session: AsyncSession, query: AnalyticsQuery, *, today: object
    ) -> QueryResult:
        if started:
            return new
        started.append(True)  # a write lands and a second request runs while this one is slow
        assert await store.run(session, query) == new
        return old

    monkeypatch.setattr(cache, "data_version", data_version)
    monkeypatch.setattr(cache.engine, "run_query", run_query)
    books = AnalyticsQuery(measures=["books"])
    assert await store.run(AsyncSession(), books) == old  # never touched: both calls are faked
    assert list(store._entries.values()) == [new]


async def test_relative_date_presets_are_part_of_the_cache_key(auth: httpx.AsyncClient) -> None:
    await small_library(auth)
    a = await query(auth, measures=["books"], date_range="last_30d")
    b = await query(auth, measures=["books"], date_range="last_90d")
    assert a["meta"]["cached"] is False
    assert b["meta"]["cached"] is False
    assert b["meta"]["date_range"]["from"] != a["meta"]["date_range"]["from"]


# ------------------------------------------------------------------------------ budget


async def test_statement_timeout_is_applied_per_request(session: AsyncSession) -> None:
    await engine.apply_budget(session)
    shown = (await session.execute(text("SHOW statement_timeout"))).scalar_one()
    assert shown in ("5s", "5000ms")


async def test_runaway_statements_are_cancelled_and_reported(session: AsyncSession) -> None:
    await engine.apply_budget(session, 50)
    with pytest.raises(DBAPIError) as caught:
        await session.execute(text("SELECT pg_sleep(2)"))
    assert engine.is_timeout(caught.value)
    await session.rollback()
    await engine.apply_budget(session, 50)
    with pytest.raises(engine.QueryTimeout) as timeout:
        await engine.execute_timed(session, text("SELECT pg_sleep(2)"))
    assert timeout.value.status_code == 504
    assert timeout.value.code == "query_timeout"
