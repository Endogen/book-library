"""Calendar arithmetic: time grains, relative date ranges, comparison windows, period series."""

import calendar
from dataclasses import dataclass
from datetime import date, timedelta

from booklib.schemas.analytics import DateWindow


@dataclass(frozen=True)
class Window:
    """Inclusive date interval."""

    start: date
    end: date

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1


def add_months(value: date, months: int) -> date:
    index = value.year * 12 + value.month - 1 + months
    year, month = divmod(index, 12)
    return date(year, month + 1, min(value.day, calendar.monthrange(year, month + 1)[1]))


def truncate(value: date, grain: str) -> date:
    if grain == "day":
        return value
    if grain == "week":  # ISO weeks start on Monday, like date_trunc('week')
        return value - timedelta(days=value.weekday())
    if grain == "month":
        return value.replace(day=1)
    if grain == "quarter":
        return date(value.year, 3 * ((value.month - 1) // 3) + 1, 1)
    return date(value.year, 1, 1)


def next_period(start: date, grain: str) -> date:
    steps = {"day": 1, "week": 7}
    if grain in steps:
        return start + timedelta(days=steps[grain])
    return add_months(start, {"month": 1, "quarter": 3, "year": 12}[grain])


def period_end(start: date, grain: str) -> date:
    return next_period(start, grain) - timedelta(days=1)


def period_series(first: date, last: date, grain: str) -> list[date]:
    """Every period start from ``first``'s period up to ``last``'s period."""
    current, stop = truncate(first, grain), truncate(last, grain)
    periods = []
    while current <= stop:
        periods.append(current)
        current = next_period(current, grain)
    return periods


def _preset_start(preset: str, today: date) -> date:
    if preset == "last_30d":
        return today - timedelta(days=29)
    if preset == "last_90d":
        return today - timedelta(days=89)
    if preset == "ytd":
        return date(today.year, 1, 1)
    return add_months(today.replace(day=1), -11)  # last_12m: twelve calendar months incl. current


def resolve_range(spec: str | DateWindow | None, today: date) -> Window | None:
    if spec is None or spec == "all":
        return None
    if isinstance(spec, DateWindow):
        return Window(spec.from_, spec.to)
    return Window(_preset_start(spec, today), today)


def _years_back(value: date, years: int) -> date:
    return add_months(value, -12 * years)


def comparison_window(window: Window, mode: str) -> Window:
    if mode == "previous_year":
        return Window(_years_back(window.start, 1), _years_back(window.end, 1))
    end = window.start - timedelta(days=1)
    return Window(end - timedelta(days=window.days - 1), end)
