"""How a dimension is grouped: SQL group key, display label, drill-down rules, gap-filling domain.

One small strategy class per way of grouping; catalog entries just pick one.
"""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import ColumnElement, Date, Integer, cast, extract, func, literal

from booklib.schemas.analytics import FilterRule
from booklib.services.analytics import temporal
from booklib.services.analytics.buckets import BucketScheme, LabelStyle
from booklib.services.analytics.temporal import Window

UNKNOWN = "Unknown"
MAX_DOMAIN = 1000
MAX_SERIES_DOMAIN = 120  # one 'Meditations' (AD 180) must not turn a decade chart into 180 bars
Source = Callable[[], ColumnElement]


@dataclass(frozen=True)
class DimPlan:
    """Per-query settings of one grouped dimension."""

    grain: str = "month"
    scheme: BucketScheme | None = None
    source: ColumnElement | None = None  # the unnest() column of a fan-out dimension
    window: Window | None = None  # date_range when this dimension is the date_field


def clean_text(column: ColumnElement) -> ColumnElement:
    """Blank strings count as missing."""
    return func.nullif(func.btrim(column), "")


def _range(first: int, last: int, step: int = 1, limit: int = MAX_DOMAIN) -> list[int] | None:
    values = list(range(first, last + 1, step))
    return values if len(values) <= limit else None


class Grouping:
    fan_out = False
    ordered = False  # natural order of the dimension itself is the default sort

    def expr(self, plan: DimPlan) -> ColumnElement:
        raise NotImplementedError

    def normalise(self, raw: Any) -> Any:
        return raw

    def label(self, raw: Any, plan: DimPlan) -> Any:
        return raw

    def drill(self, key: str, raw: Any, plan: DimPlan) -> list[FilterRule]:
        return [FilterRule(field=key, op="eq", value=raw)]

    def domain(self, observed: list[Any], plan: DimPlan) -> list[Any] | None:
        return None

    def sort_key(self, raw: Any) -> Any:
        return raw


@dataclass(frozen=True)
class Plain(Grouping):
    source: Source

    def expr(self, plan: DimPlan) -> ColumnElement:
        return clean_text(self.source())


@dataclass(frozen=True)
class FanOut(Grouping):
    """One group per array element (tags, categories, authors); NULL group for empty arrays."""

    array: Source
    fan_out = True

    def expr(self, plan: DimPlan) -> ColumnElement:
        assert plan.source is not None
        return clean_text(plan.source)


@dataclass(frozen=True)
class Enum(Grouping):
    source: Source
    values: tuple[str, ...]
    ordered = True

    def expr(self, plan: DimPlan) -> ColumnElement:
        return self.source()

    def normalise(self, raw: Any) -> Any:
        return getattr(raw, "value", raw)

    def sort_key(self, raw: Any) -> Any:
        return self.values.index(raw) if raw in self.values else len(self.values)


@dataclass(frozen=True)
class Boolean(Grouping):
    source: Source

    def expr(self, plan: DimPlan) -> ColumnElement:
        return self.source()

    def label(self, raw: Any, plan: DimPlan) -> Any:
        return "Yes" if raw else "No"

    def sort_key(self, raw: Any) -> Any:
        return not raw


@dataclass(frozen=True)
class Bucketed(Grouping):
    """Numeric value -> bucket index; the scheme (step / auto / edges) is resolved per query."""

    source: Source
    style: LabelStyle = "range"
    step: Decimal | None = None  # fixed default step; None = auto-size from the data
    minimum_step: Decimal = Decimal(1)
    ordered = True

    def expr(self, plan: DimPlan) -> ColumnElement:
        assert plan.scheme is not None
        return plan.scheme.index_expr(self.source())

    def label(self, raw: Any, plan: DimPlan) -> Any:
        assert plan.scheme is not None
        return plan.scheme.label(int(raw))

    def drill(self, key: str, raw: Any, plan: DimPlan) -> list[FilterRule]:
        assert plan.scheme is not None
        low, high = plan.scheme.bounds(int(raw))
        rules = []
        if low is not None:
            rules.append(FilterRule(field=key, op="gte", value=float(low)))
        if high is not None:
            rules.append(FilterRule(field=key, op="lt", value=float(high)))
        return rules

    def domain(self, observed: list[Any], plan: DimPlan) -> list[Any] | None:
        if not observed or plan.scheme is None:
            return None
        return plan.scheme.indices(int(min(observed)), int(max(observed)))


@dataclass(frozen=True)
class Temporal(Grouping):
    source: Source  # date-valued
    ordered = True

    def expr(self, plan: DimPlan) -> ColumnElement:
        return cast(func.date_trunc(literal(plan.grain), self.source()), Date)

    def label(self, raw: date, plan: DimPlan) -> str:
        return raw.isoformat()

    def drill(self, key: str, raw: date, plan: DimPlan) -> list[FilterRule]:
        end = temporal.period_end(raw, plan.grain)
        return [FilterRule(field=key, op="between", value=[raw.isoformat(), end.isoformat()])]

    def domain(self, observed: list[Any], plan: DimPlan) -> list[Any] | None:
        if plan.window is not None:
            first, last = plan.window.start, plan.window.end
        elif observed:
            first, last = min(observed), max(observed)
        else:
            return None
        if temporal.more_periods_than(first, last, plan.grain, MAX_DOMAIN):
            return None  # e.g. a 9999-year window: do not even build the list
        series = temporal.period_series(first, last, plan.grain)
        return series if len(series) <= MAX_DOMAIN else None


@dataclass(frozen=True)
class DatePart(Grouping):
    """Weekday (1 = Monday) or month of year (1 = January) of a date; a fixed, complete domain."""

    source: Source
    part: str  # "isodow" | "month"
    names: tuple[str, ...]
    ordered = True

    def expr(self, plan: DimPlan) -> ColumnElement:
        return cast(extract(self.part, self.source()), Integer)

    def label(self, raw: Any, plan: DimPlan) -> str:
        return self.names[int(raw) - 1]

    def domain(self, observed: list[Any], plan: DimPlan) -> list[Any] | None:
        return list(range(1, len(self.names) + 1))


@dataclass(frozen=True)
class IntegerSeries(Grouping):
    """Whole numbers on a regular grid (publication year, decade)."""

    source: Source
    step: int = 1
    suffix: str = ""
    ordered = True

    def expr(self, plan: DimPlan) -> ColumnElement:
        return self.source()

    def label(self, raw: Any, plan: DimPlan) -> str:
        return f"{int(raw)}{self.suffix}"

    def domain(self, observed: list[Any], plan: DimPlan) -> list[Any] | None:
        if not observed:
            return None
        return _range(int(min(observed)), int(max(observed)), self.step, MAX_SERIES_DOMAIN)
