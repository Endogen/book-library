"""Period comparison: windows, deltas (abs and %), zero baselines, grouped comparisons."""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.analytics.support import D, added, by, query, set_dates, small_library


@pytest.fixture
async def library(auth: httpx.AsyncClient, session: AsyncSession) -> dict[str, dict[str, Any]]:
    """A1 2023-12-20, A2 2024-01-20, A3 2024-03-05, A4 2023-03-10."""
    books = await small_library(auth)
    for title, when in {
        "A1": added(2023, 12, 20),
        "A2": added(2024, 1, 20),
        "A3": added(2024, 3, 5),
        "A4": added(2023, 3, 10),
    }.items():
        await set_dates(session, books[title]["id"], created_at=when)
    return books


RANGE = {"from": "2024-01-01", "to": "2024-03-31"}  # 91 days


async def test_previous_period_compares_with_the_preceding_window_of_equal_length(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(
        auth,
        measures=["books", "pages", "avg_rating"],
        date_range=RANGE,
        compare="previous_period",
    )
    # current: A2 (300 pages, 5.0), A3 -> 2 books; previous 2023-10-02..2023-12-31: A1 (100, 4.0)
    assert result["totals"] == {"books": 2, "pages": 300, "avg_rating": 5.0}
    comparison = result["comparison"]
    assert comparison["range"] == {"field": "added_at", "from": "2023-10-02", "to": "2023-12-31"}
    assert comparison["totals"] == {"books": 1, "pages": 100, "avg_rating": 4.0}
    assert comparison["delta"]["books"] == {"abs": 1, "pct": 100.0}
    assert comparison["delta"]["pages"] == {"abs": 200, "pct": 200.0}
    assert comparison["delta"]["avg_rating"] == {"abs": 1.0, "pct": 25.0}


async def test_previous_year_shifts_both_ends_back_one_year(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(
        auth,
        measures=["books", "pages"],
        date_range=RANGE,
        compare="previous_year",
    )
    comparison = result["comparison"]
    assert comparison["range"]["from"] == "2023-01-01"
    assert comparison["range"]["to"] == "2023-03-31"
    assert comparison["totals"] == {"books": 1, "pages": 250}  # A4
    assert comparison["delta"]["books"] == {"abs": 1, "pct": 100.0}
    assert comparison["delta"]["pages"] == {"abs": 50, "pct": 20.0}


async def test_zero_baseline_has_no_percentage(auth: httpx.AsyncClient, library: Any) -> None:
    result = await query(
        auth,
        measures=["books"],
        date_range={"from": "2024-01-01", "to": "2024-01-31"},
        compare="previous_year",  # 2023-01 has no books
    )
    assert result["comparison"]["totals"] == {"books": 0}
    assert result["comparison"]["delta"]["books"] == {"abs": 1, "pct": None}


async def test_null_measures_have_null_deltas(auth: httpx.AsyncClient, library: Any) -> None:
    result = await query(
        auth,
        measures=["avg_rating"],
        date_range={"from": "2024-03-01", "to": "2024-03-31"},  # A3: unrated
        compare="previous_year",
    )
    assert result["totals"]["avg_rating"] is None
    assert result["comparison"]["delta"]["avg_rating"] == {"abs": None, "pct": None}


async def test_comparison_rows_follow_the_same_dimensions_and_grouping(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(
        auth,
        measures=["books"],
        dimensions=["category"],
        date_range=RANGE,
        compare="previous_year",
    )
    assert by(result, "category", "books") == {"Fiction": 1, "Classic": 1, "Unknown": 1}
    previous = by({"rows": result["comparison"]["rows"]}, "category", "books")
    assert previous == {"Fiction": 1}  # A4
    assert result["comparison"]["totals"]["books"] == 1


async def test_comparison_of_a_time_series_is_gap_filled_over_its_own_window(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(
        auth,
        measures=["books"],
        dimensions=["added_at"],
        date_range=RANGE,
        compare="previous_year",
    )
    assert list(by(result, "added_at", "books")) == ["2024-01-01", "2024-02-01", "2024-03-01"]
    previous = {r["added_at"]: r["books"] for r in result["comparison"]["rows"]}
    assert previous == {"2023-01-01": 0, "2023-02-01": 0, "2023-03-01": 1}


async def test_buckets_are_computed_for_the_current_period_and_reused(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(
        auth,
        measures=["books"],
        dimensions=["pages"],
        date_range=RANGE,
        compare="previous_year",
    )
    # current period holds a single page count (300): minimum step 10 applies to both periods
    assert [r["pages"] for r in result["rows"]] == [f"300{D}309", "Unknown"]
    assert [r["pages"] for r in result["comparison"]["rows"]] == [f"250{D}259"]
