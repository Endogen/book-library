"""Yearly goals: pure pace projection plus GET/PUT /analytics/goals."""

from datetime import date
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.services.analytics import goals
from tests.analytics.support import set_dates
from tests.helpers import create_book

GOALS = "/api/v1/analytics/goals"
MID_2025 = date(2025, 7, 2)  # day 183 of 365: half way


def test_elapsed_fraction() -> None:
    assert goals.elapsed_fraction(date(2025, 12, 31), 2025) == 1.0
    assert goals.elapsed_fraction(date(2024, 12, 31), 2024) == 1.0  # leap year
    assert goals.elapsed_fraction(date(2025, 1, 1), 2025) == pytest.approx(1 / 365)
    assert goals.elapsed_fraction(MID_2025, 2024) == 1.0
    assert goals.elapsed_fraction(MID_2025, 2026) == 0.0


@pytest.mark.parametrize(
    ("done", "status"),
    [(2, "behind"), (4, "behind"), (5, "on_track"), (6, "on_track"), (7, "on_track"),
     (8, "ahead"), (11, "ahead"), (12, "done"), (15, "done")],
)  # fmt: skip
def test_reading_pace_half_way_through_the_year(done: int, status: str) -> None:
    progress = goals.project_progress(done, 12, MID_2025, 2025)
    assert progress.status == status
    assert progress.on_track is (status != "behind")
    assert progress.expected_by_now == 6.0
    assert progress.pct == round(100 * done / 12, 1)
    assert progress.projected == pytest.approx(done / (183 / 365), abs=0.05)


def test_the_first_days_of_the_year_do_not_panic() -> None:
    progress = goals.project_progress(1, 12, date(2025, 1, 2), 2025)
    assert (progress.status, progress.expected_by_now) == ("on_track", 0.1)


BUDGET_CASES = [
    (300, "ahead"), (400, "ahead"), (430, "on_track"), (500, "on_track"), (590, "on_track"),
    (610, "behind"), (1000, "behind"), (1001, "missed"), (1500, "missed"),
]  # fmt: skip


@pytest.mark.parametrize(("done", "status"), BUDGET_CASES)
def test_budget_is_on_pace_when_not_overspent(done: float, status: str) -> None:
    progress = goals.project_progress(done, 1000, MID_2025, 2025, lower_is_better=True)
    assert progress.status == status
    assert progress.on_track is (status in ("ahead", "on_track"))


def test_the_last_day_of_the_year_is_not_over_yet() -> None:
    progress = goals.project_progress(49, 50, date(2026, 12, 31), 2026)
    assert progress.status == "on_track"


def test_finished_and_upcoming_years() -> None:
    assert goals.project_progress(10, 12, MID_2025, 2024).status == "missed"
    assert goals.project_progress(12, 12, MID_2025, 2024).status == "done"
    kept = goals.project_progress(900, 1000, MID_2025, 2024, lower_is_better=True)
    assert (kept.status, kept.on_track, kept.projected) == ("done", True, 900.0)
    blown = goals.project_progress(1100, 1000, MID_2025, 2024, lower_is_better=True)
    assert (blown.status, blown.on_track) == ("missed", False)
    future = goals.project_progress(0, 12, MID_2025, 2026)
    assert (future.status, future.projected, future.expected_by_now) == ("upcoming", None, 0.0)
    assert future.on_track is False


# ------------------------------------------------------------------------ over HTTP


async def test_goals_start_empty_and_are_public(anonymous: httpx.AsyncClient) -> None:
    response = await anonymous.get(GOALS, params={"year": 2025})
    assert response.status_code == 200
    assert response.json() == {
        "year": 2025,
        "reading_target": None,
        "buying_target": None,
        "buying_budget": None,
        "reading": None,
        "buying_count": None,
        "buying_spend": None,
    }


async def test_writing_goals_requires_authentication(anonymous: httpx.AsyncClient) -> None:
    response = await anonymous.put(GOALS, json={"reading_target": 10})
    assert response.status_code == 401


async def test_goals_are_stored_updated_partially_and_cleared(auth: httpx.AsyncClient) -> None:
    first = await auth.put(GOALS, json={"reading_target": 24, "buying_budget": "500.50"})
    assert first.status_code == 200, first.text
    body = first.json()
    assert (body["reading_target"], body["buying_budget"], body["buying_target"]) == (
        24,
        500.5,
        None,
    )
    await auth.put(GOALS, json={"buying_target": 10})  # others are kept
    stored = (await auth.get(GOALS)).json()
    assert (stored["reading_target"], stored["buying_target"], stored["buying_budget"]) == (
        24,
        10,
        500.5,
    )
    await auth.put(GOALS, json={"reading_target": None})  # null clears
    cleared = (await auth.get(GOALS)).json()
    assert cleared["reading_target"] is None
    assert cleared["reading"] is None
    assert cleared["buying_target"] == 10


@pytest.mark.parametrize(
    "body",
    [{"reading_target": 0}, {"reading_target": -1}, {"buying_budget": "-5"}, {"nope": 1}],
)
async def test_invalid_goals_are_rejected(auth: httpx.AsyncClient, body: dict[str, Any]) -> None:
    assert (await auth.put(GOALS, json=body)).status_code == 422


async def test_progress_is_measured_from_the_library(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    year = 2021  # a finished year: only "done"/"missed" statuses, deterministic
    read = {"read_status": "read"}
    rows: list[tuple[str, dict[str, Any]]] = [
        ("R1", {**read, "read_date": date(2021, 2, 1), "buy_date": date(2021, 1, 5)}),
        ("R2", {**read, "read_date": date(2021, 12, 31), "buy_date": date(2021, 3, 1)}),
        ("R3", {**read, "read_date": date(2020, 12, 31), "buy_date": date(2020, 6, 1)}),
        ("U4", {"buy_date": date(2022, 1, 1)}),
    ]
    prices = {"R1": 12, "R2": 18, "R3": 100, "U4": 7}
    for title, columns in rows:
        book = await create_book(auth, title=title, buy_price=prices[title])
        await set_dates(session, book["id"], **columns)
    await auth.put(GOALS, json={"reading_target": 2, "buying_target": 5, "buying_budget": 40})
    body = (await auth.get(GOALS, params={"year": year})).json()
    assert body["year"] == year
    assert body["reading"]["done"] == 2
    assert body["reading"]["status"] == "done"
    assert body["buying_count"]["done"] == 2  # R1, R2 bought in 2021
    assert body["buying_count"]["status"] == "missed"
    assert body["buying_spend"]["done"] == 30
    assert body["buying_spend"]["pct"] == 75.0
    assert body["buying_spend"]["status"] == "done"  # under budget in a finished year
    earlier = (await auth.get(GOALS, params={"year": 2020})).json()
    assert earlier["reading"]["done"] == 1
    assert earlier["buying_spend"]["done"] == 100
    assert earlier["buying_spend"]["status"] == "missed"
    assert (await auth.get(GOALS, params={"year": "abc"})).status_code == 422
