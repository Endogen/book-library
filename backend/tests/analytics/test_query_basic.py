"""POST /analytics/query: dimensions, measures, totals, multi-value fan-out, Unknown buckets."""

import httpx
import pytest

from tests.analytics.support import Q, by, query, small_library


@pytest.fixture
async def library(auth: httpx.AsyncClient) -> None:
    await small_library(auth)


async def test_query_is_public_and_returns_the_documented_envelope(
    anonymous: httpx.AsyncClient, library: None
) -> None:
    result = await query(anonymous, measures=["books"], dimensions=["language"])
    assert [c["key"] for c in result["columns"]] == ["language", "books"]
    assert result["columns"][0]["kind"] == "dimension"
    assert result["columns"][1]["kind"] == "measure"
    assert by(result, "language", "books") == {"en": 3, "de": 1}
    assert result["totals"] == {"books": 4}
    assert result["comparison"] is None
    meta = result["meta"]
    assert meta["row_count"] == 2
    assert meta["truncated"] is False
    assert meta["elapsed_ms"] >= 0


async def test_no_dimension_yields_one_row_equal_to_totals(
    auth: httpx.AsyncClient, library: None
) -> None:
    result = await query(auth, measures=["books", "pages", "authors_distinct"])
    assert result["rows"] == [{"books": 4, "pages": 650, "authors_distinct": 2}]
    assert result["totals"] == result["rows"][0]


async def test_multi_value_tags_fan_out_but_totals_count_distinct_books(
    auth: httpx.AsyncClient, library: None
) -> None:
    result = await query(auth, measures=["books", "pages"], dimensions=["tag"])
    assert by(result, "tag", "books") == {"t1": 2, "t2": 2, "t3": 1, "Unknown": 1}
    # A1 (100 pages) sits in t1+t2+t3, A2 (300) in t1, A4 (250) in t2, A3 (no tags, no pages)
    assert by(result, "tag", "pages") == {"t1": 400, "t2": 350, "t3": 100, "Unknown": 0}
    assert sum(r["books"] for r in result["rows"]) == 6  # fan-out
    assert result["totals"] == {"books": 4, "pages": 650}  # no double counting


async def test_distinct_authors_per_group_and_overall(
    auth: httpx.AsyncClient, library: None
) -> None:
    result = await query(auth, measures=["authors_distinct"], dimensions=["tag"])
    assert by(result, "tag", "authors_distinct") == {"t1": 2, "t2": 1, "t3": 1, "Unknown": 1}
    assert result["totals"] == {"authors_distinct": 2}


async def test_two_multi_value_dimensions_group_by_pairs(
    auth: httpx.AsyncClient, library: None
) -> None:
    result = await query(auth, measures=["books"], dimensions=["category", "tag"])
    pairs = {(r["category"], r["tag"]): r["books"] for r in result["rows"]}
    assert pairs[("Fiction", "t1")] == 2  # A1, A2
    assert pairs[("Fiction", "t2")] == 2  # A1, A4
    assert pairs[("Classic", "t1")] == 1  # A2
    assert pairs[("Unknown", "Unknown")] == 1  # A3
    assert result["totals"]["books"] == 4


async def test_unknown_bucket_for_null_and_default_order_is_measure_desc(
    auth: httpx.AsyncClient, library: None
) -> None:
    result = await query(auth, measures=["books"], dimensions=["publisher"])
    assert [r["publisher"] for r in result["rows"]][0] == "P1"
    assert by(result, "publisher", "books") == {"P1": 2, "P2": 1, "Unknown": 1}


async def test_average_and_ratio_measures(auth: httpx.AsyncClient, library: None) -> None:
    result = await query(
        auth,
        measures=["avg_rating", "rated_books", "avg_pages", "spent", "avg_price", "read_pct"],
        dimensions=["category"],
    )
    fiction = next(r for r in result["rows"] if r["category"] == "Fiction")
    assert fiction["avg_rating"] == 4.0  # A1 4, A2 5, A4 3
    assert fiction["rated_books"] == 3
    assert fiction["spent"] == 60  # 10 + 30 + 20
    assert fiction["avg_price"] == 20.0
    assert fiction["read_pct"] == pytest.approx(66.6667, abs=1e-3)  # A1, A2 read; A4 unread
    unknown = next(r for r in result["rows"] if r["category"] == "Unknown")
    assert unknown["avg_rating"] is None  # NULL, not 0
    assert unknown["spent"] == 0
    assert unknown["read_pct"] == 0
    assert result["totals"]["read_pct"] == 50.0


async def test_sort_and_limit_report_truncation(auth: httpx.AsyncClient, library: None) -> None:
    result = await query(
        auth,
        measures=["books"],
        dimensions=["tag"],
        sort=[{"by": "tag", "dir": "asc"}],
        limit=2,
    )
    assert [r["tag"] for r in result["rows"]] == ["t1", "t2"]
    assert result["meta"]["truncated"] is True
    assert result["meta"]["row_count"] == 2
    assert result["totals"]["books"] == 4  # totals ignore the limit


async def test_limit_is_capped_at_1000(auth: httpx.AsyncClient, library: None) -> None:
    result = await query(auth, measures=["books"], limit=5000)
    assert result["meta"]["limit"] == 1000


async def test_boolean_dimension_labels(auth: httpx.AsyncClient, library: None) -> None:
    result = await query(auth, measures=["books"], dimensions=["has_barcode"])
    assert by(result, "has_barcode", "books") == {"No": 4}


async def test_enum_dimension_uses_natural_order(auth: httpx.AsyncClient, library: None) -> None:
    result = await query(auth, measures=["books"], dimensions=["rarity"])
    assert [r["rarity"] for r in result["rows"]] == ["common", "rare", "Unknown"]


async def test_measure_and_dimension_with_same_key_are_rejected(
    auth: httpx.AsyncClient, library: None
) -> None:
    response = await auth.post(Q, json={"measures": ["pages"], "dimensions": ["pages"]})
    assert response.status_code == 422
    assert "both a measure and a dimension" in response.text
