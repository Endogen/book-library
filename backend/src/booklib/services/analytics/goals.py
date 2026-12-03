"""Yearly reading / buying goals: stored in app_settings, progress measured by the query engine."""

import calendar
from datetime import date
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from booklib.schemas.analytics import (
    AnalyticsQuery,
    DateWindow,
    GoalProgress,
    GoalsInput,
    GoalsResponse,
)
from booklib.services import app_settings
from booklib.services.analytics import engine
from booklib.services.viewer import Viewer

SETTINGS_KEY = "analytics.goals"
TOLERANCE = 0.1  # within 10 % of the expected pace (at least one unit) counts as on track


# ---------------------------------------------------------------------------- pure projection


def elapsed_fraction(today: date, year: int) -> float:
    """Share of ``year`` that has passed as of ``today`` (0 before it starts, 1 after it ends)."""
    if year < today.year:
        return 1.0
    if year > today.year:
        return 0.0
    days = 366 if calendar.isleap(year) else 365
    return today.timetuple().tm_yday / days


def _pace_status(done: float, target: float, fraction: float, *, lower_is_better: bool) -> str:
    """Compare ``done`` with the linear pace; a budget is on pace when it is *not* overspent."""
    expected = target * fraction
    margin = max(1.0 if not lower_is_better else 0.0, TOLERANCE * target)
    if done >= expected + margin:
        return "behind" if lower_is_better else "ahead"
    if done <= expected - margin:
        return "ahead" if lower_is_better else "behind"
    return "on_track"


def _status(done: float, target: float, fraction: float, *, lower_is_better: bool) -> str:
    if lower_is_better and done > target:
        return "missed"
    if fraction == 0:
        return "upcoming"
    if fraction == 1:
        return "done" if lower_is_better or done >= target else "missed"
    if not lower_is_better and done >= target:
        return "done"
    return _pace_status(done, target, fraction, lower_is_better=lower_is_better)


def project_progress(
    done: float, target: float, today: date, year: int, *, lower_is_better: bool = False
) -> GoalProgress:
    """Linear pace projection.

    ``lower_is_better`` flips the meaning for budgets: staying under the pace is "ahead", and
    exceeding the whole budget is "missed" at any time of the year.
    """
    fraction = elapsed_fraction(today, year)
    status = _status(done, target, fraction, lower_is_better=lower_is_better)
    projected = round(done / fraction, 1) if fraction > 0 else None
    return GoalProgress(
        target=target,
        done=round(done, 2),
        pct=round(100 * done / target, 1),
        expected_by_now=round(target * fraction, 1),
        projected=projected,
        status=status,  # type: ignore[arg-type]
        on_track=status in ("done", "ahead", "on_track"),
    )


# ---------------------------------------------------------------------------- storage


async def read_targets(session: AsyncSession) -> dict[str, Any]:
    stored = await app_settings.get_value(session, SETTINGS_KEY, {}) or {}
    return {key: stored.get(key) for key in ("reading_target", "buying_target", "buying_budget")}


async def update_targets(session: AsyncSession, body: GoalsInput) -> None:
    """Partial update: only the fields present in the request change (null clears)."""
    targets = await read_targets(session)
    for key in body.model_fields_set:
        value = getattr(body, key)
        targets[key] = None if value is None else float(value) if key == "buying_budget" else value
    await app_settings.set_value(session, SETTINGS_KEY, targets)


# ---------------------------------------------------------------------------- measuring


async def _totals(
    session: AsyncSession, year: int, today: date, date_field: str, *measures: str
) -> dict[str, Any]:
    window = DateWindow(**{"from": date(year, 1, 1), "to": date(year, 12, 31)})
    query = AnalyticsQuery(measures=list(measures), date_field=date_field, date_range=window)
    return (await engine.run_query(session, query, today=today)).totals


def _visible_targets(targets: dict[str, Any], viewer: Viewer) -> dict[str, Any]:
    """Buying goals are built from purchase dates and prices: a visitor sees only reading."""
    if viewer.is_owner:
        return targets
    return {**targets, "buying_target": None, "buying_budget": None}


async def progress(
    session: AsyncSession, year: int, today: date | None = None, *, viewer: Viewer
) -> GoalsResponse:
    day = today or date.today()
    targets = _visible_targets(await read_targets(session), viewer)
    reading, count, budget = (
        targets[k] for k in ("reading_target", "buying_target", "buying_budget")
    )
    read = await _totals(session, year, day, "finished_at", "books_read") if reading else {}
    bought = (
        await _totals(session, year, day, "bought_at", "books", "spent") if count or budget else {}
    )

    def pace(done: float, target: float | None, *, budget: bool = False) -> GoalProgress | None:
        if not target:
            return None
        return project_progress(done, target, day, year, lower_is_better=budget)

    return GoalsResponse(
        year=year,
        reading_target=reading,
        buying_target=count,
        buying_budget=budget,
        reading=pace(read.get("books_read", 0), reading),
        buying_count=pace(bought.get("books", 0), count),
        buying_spend=pace(float(bought.get("spent") or 0), budget, budget=True),
    )
