"""Temporal dimensions: grains, gap-filling, date ranges, NULL dates, multi-dimension fill."""

from datetime import date
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.services.analytics import results
from tests.analytics.support import added, by, query, set_dates, small_library


@pytest.fixture
async def library(auth: httpx.AsyncClient, session: AsyncSession) -> dict[str, dict[str, Any]]:
    """A1 Jan 10, A2 Jan 20, A3 Mar 5, A4 Jun 15 (all 2024)."""
    books = await small_library(auth)
    for title, when in {
        "A1": added(2024, 1, 10),
        "A2": added(2024, 1, 20),
        "A3": added(2024, 3, 5),
        "A4": added(2024, 6, 15),
    }.items():
        await set_dates(session, books[title]["id"], created_at=when)
    return books


async def test_months_are_gap_filled(auth: httpx.AsyncClient, library: Any) -> None:
    result = await query(auth, measures=["books", "pages"], dimensions=["added_at"])
    assert by(result, "added_at", "books") == {
        "2024-01-01": 2,
        "2024-02-01": 0,
        "2024-03-01": 1,
        "2024-04-01": 0,
        "2024-05-01": 0,
        "2024-06-01": 1,
    }
    assert by(result, "added_at", "pages")["2024-01-01"] == 400
    assert [r["added_at"] for r in result["rows"]] == sorted(r["added_at"] for r in result["rows"])
    assert result["meta"]["time_grain"] == "month"
    assert result["columns"][0]["grain"] == "month"


async def test_year_and_quarter_grains(auth: httpx.AsyncClient, library: Any) -> None:
    year = await query(auth, measures=["books"], dimensions=["added_at"], time_grain="year")
    assert by(year, "added_at", "books") == {"2024-01-01": 4}
    quarter = await query(auth, measures=["books"], dimensions=["added_at"], time_grain="quarter")
    assert by(quarter, "added_at", "books") == {"2024-01-01": 3, "2024-04-01": 1}


async def test_week_grain_starts_on_monday_and_fills_weeks(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(auth, measures=["books"], dimensions=["added_at"], time_grain="week")
    counts = by(result, "added_at", "books")
    assert counts["2024-01-08"] == 1  # Wed Jan 10 -> Monday Jan 8
    assert counts["2024-01-15"] == 1  # Sat Jan 20 -> Monday Jan 15
    assert counts["2024-01-22"] == 0  # gap week
    assert counts["2024-03-04"] == 1
    assert counts["2024-06-10"] == 1
    assert len(result["rows"]) == 23  # Jan 8 .. Jun 10 inclusive: 22 weeks apart


async def test_day_grain_has_one_row_per_day(auth: httpx.AsyncClient, library: Any) -> None:
    result = await query(auth, measures=["books"], dimensions=["added_at"], time_grain="day")
    assert len(result["rows"]) == 158  # Jan 10 .. Jun 15
    assert sum(r["books"] for r in result["rows"]) == 4


async def test_date_range_bounds_the_series_even_beyond_the_data(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(
        auth,
        measures=["books"],
        dimensions=["added_at"],
        date_range={"from": "2024-01-01", "to": "2024-08-31"},
    )
    months = by(result, "added_at", "books")
    assert next(iter(months)) == "2024-01-01"
    assert list(months)[-1] == "2024-08-01"
    assert months["2024-07-01"] == 0
    assert result["meta"]["date_range"] == {
        "field": "added_at",
        "from": "2024-01-01",
        "to": "2024-08-31",
    }


async def test_date_range_filters_books_and_is_inclusive(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(
        auth,
        measures=["books"],
        dimensions=["added_at"],
        date_range={"from": "2024-02-01", "to": "2024-04-30"},
    )
    assert result["totals"]["books"] == 1  # A3 only
    assert by(result, "added_at", "books") == {
        "2024-02-01": 0,
        "2024-03-01": 1,
        "2024-04-01": 0,
    }
    edge = await query(
        auth, measures=["books"], date_range={"from": "2024-01-10", "to": "2024-01-20"}
    )
    assert edge["totals"]["books"] == 2  # both boundary days included


async def test_date_field_selects_which_date_the_range_applies_to(
    auth: httpx.AsyncClient, library: dict[str, dict[str, Any]], session: AsyncSession
) -> None:
    await set_dates(session, library["A1"]["id"], read_date=date(2024, 5, 1))
    await set_dates(session, library["A2"]["id"], read_date=date(2023, 5, 1))
    result = await query(
        auth,
        measures=["books_read"],
        date_field="finished_at",
        date_range={"from": "2024-01-01", "to": "2024-12-31"},
    )
    assert result["totals"]["books_read"] == 1


async def test_gap_fill_can_be_disabled(auth: httpx.AsyncClient, library: Any) -> None:
    result = await query(auth, measures=["books"], dimensions=["added_at"], gap_fill=False)
    assert by(result, "added_at", "books") == {"2024-01-01": 2, "2024-03-01": 1, "2024-06-01": 1}


async def test_gap_fill_never_builds_a_huge_product_of_domains(
    auth: httpx.AsyncClient,
    library: dict[str, dict[str, Any]],
    session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Three day-grain dimensions of ~100 days each are a million cells: skip, do not build."""
    for title, when in {"A1": date(2024, 1, 1), "A2": date(2024, 4, 10)}.items():
        await set_dates(
            session, library[title]["id"], buy_date=when, started_date=when, read_date=when
        )

    def refuse(*_: Any, **__: Any) -> None:
        raise AssertionError("the cartesian product must not be materialised")

    monkeypatch.setattr(results, "product", refuse)
    result = await query(
        auth,
        measures=["books"],
        dimensions=["bought_at", "started_at", "finished_at"],
        time_grain="day",
    )
    assert result["meta"]["truncated"] is False
    assert 2 <= len(result["rows"]) < 100  # only the observed cells, no zero fill


async def test_null_dates_form_an_unknown_bucket_at_the_end(
    auth: httpx.AsyncClient, library: dict[str, dict[str, Any]], session: AsyncSession
) -> None:
    await set_dates(session, library["A1"]["id"], buy_date=date(2024, 1, 5))
    await set_dates(session, library["A2"]["id"], buy_date=date(2024, 3, 9))
    result = await query(auth, measures=["books"], dimensions=["bought_at"])
    assert by(result, "bought_at", "books") == {
        "2024-01-01": 1,
        "2024-02-01": 0,
        "2024-03-01": 1,
        "Unknown": 2,
    }
    assert result["rows"][-1]["bought_at"] == "Unknown"


async def test_gap_fill_runs_per_combination_of_the_other_dimensions(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(auth, measures=["books"], dimensions=["category", "added_at"])
    cells = {(r["category"], r["added_at"]): r["books"] for r in result["rows"]}
    assert len(result["rows"]) == 3 * 6  # Fiction, Classic, Unknown x Jan..Jun
    assert cells[("Fiction", "2024-01-01")] == 2  # A1, A2
    assert cells[("Fiction", "2024-06-01")] == 1  # A4
    assert cells[("Classic", "2024-01-01")] == 1  # A2
    assert cells[("Classic", "2024-03-01")] == 0
    assert cells[("Unknown", "2024-03-01")] == 1  # A3 has no category
    assert result["totals"]["books"] == 4


async def test_weekday_dimension_has_a_complete_domain(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(auth, measures=["books"], dimensions=["added_weekday"])
    assert by(result, "added_weekday", "books") == {
        "Mon": 0,
        "Tue": 1,  # A3 Mar 5
        "Wed": 1,  # A1 Jan 10
        "Thu": 0,
        "Fri": 0,
        "Sat": 2,  # A2 Jan 20, A4 Jun 15
        "Sun": 0,
    }


async def test_month_of_year_heatmap_grid_is_complete(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(auth, measures=["books"], dimensions=["added_weekday", "added_month"])
    assert len(result["rows"]) == 7 * 12
    cells = {(r["added_weekday"], r["added_month"]): r["books"] for r in result["rows"]}
    assert cells[("Wed", "Jan")] == 1
    assert cells[("Sat", "Jun")] == 1
    assert sum(cells.values()) == 4


async def test_sorting_by_a_measure_keeps_the_ranking_without_filling(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(
        auth,
        measures=["books"],
        dimensions=["added_at"],
        sort=[{"by": "books", "dir": "desc"}],
    )
    assert [r["books"] for r in result["rows"]] == [2, 1, 1]


async def test_relative_presets_resolve_against_today(
    auth: httpx.AsyncClient, library: Any
) -> None:
    # the 2024 books fall outside every relative window...
    for preset in ("last_30d", "last_90d", "last_12m", "ytd"):
        result = await query(auth, measures=["books"], date_range=preset)
        assert result["totals"]["books"] == 0, preset
    # ...but "all" is the same as no range
    assert (await query(auth, measures=["books"], date_range="all"))["totals"]["books"] == 4
    today = date.today()
    window = (await query(auth, measures=["books"], date_range="last_30d"))["meta"]["date_range"]
    assert window["to"] == today.isoformat()


@pytest.mark.parametrize("grain", ["day", "week", "month", "quarter", "year"])
async def test_a_window_reaching_year_9999_is_not_a_500(
    auth: httpx.AsyncClient, library: Any, grain: str
) -> None:
    result = await query(
        auth,
        measures=["books"],
        dimensions=["added_at"],
        time_grain=grain,
        date_range={"from": "0001-01-01", "to": "9999-12-31"},
    )
    assert sum(row["books"] for row in result["rows"]) == 4  # too wide to gap-fill, still correct


@pytest.mark.parametrize("mode", ["previous_period", "previous_year"])
async def test_comparing_a_window_that_starts_in_year_1_is_a_422(
    auth: httpx.AsyncClient, library: Any, mode: str
) -> None:
    response = await auth.post(
        "/api/v1/analytics/query",
        json={
            "measures": ["books"],
            "date_range": {"from": "0001-01-01", "to": "0001-06-30"},
            "compare": mode,
        },
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_query"


async def test_an_empty_result_with_a_group_and_a_period_is_not_a_500(
    auth: httpx.AsyncClient, library: Any
) -> None:
    result = await query(
        auth,
        measures=["books"],
        dimensions=["author", "added_at"],
        filter={"op": "and", "children": [{"field": "title", "op": "eq", "value": "no such book"}]},
        date_range="ytd",
    )
    assert result["rows"] == []
