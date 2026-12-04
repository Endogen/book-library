"""Bucketing of numeric dimensions (rating, pages, price): fixed step, auto size or edges."""

import math
from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Literal

from sqlalchemy import ColumnElement, Integer, Numeric, SQLColumnExpression, cast, func, literal
from sqlalchemy.dialects.postgresql import array

LabelStyle = Literal["inclusive", "range", "floor"]
TARGET_BUCKETS = 8
DASH = chr(0x2013)  # en dash


def _fmt(value: Decimal) -> str:
    text = format(value.normalize(), "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def nice_step(low: Decimal, high: Decimal, *, minimum: Decimal = Decimal(1)) -> Decimal:
    """A 1/2/5 x 10^n step giving at most about TARGET_BUCKETS buckets across [low, high]."""
    span = float(high - low)
    if span <= 0:
        return minimum
    raw = span / TARGET_BUCKETS
    magnitude = 10 ** math.floor(math.log10(raw))
    step = next(m * magnitude for m in (1, 2, 5, 10) if m * magnitude >= raw)
    return max(Decimal(str(step)), minimum)


@dataclass(frozen=True)
class BucketScheme:
    """Maps a value to an integer bucket index, and an index back to bounds and a label.

    ``step`` schemes use ``floor(value / step)``; ``edges`` schemes use ``width_bucket`` (index 0
    is "below the first edge", index ``len(edges)`` is "at or above the last edge").
    """

    step: Decimal | None = None
    edges: tuple[Decimal, ...] | None = None
    style: LabelStyle = "range"

    def index_expr(self, column: SQLColumnExpression[Any]) -> ColumnElement:
        if self.edges is not None:
            thresholds = array([literal(edge, Numeric) for edge in self.edges])
            return func.width_bucket(column, thresholds, type_=Integer)
        assert self.step is not None
        return cast(func.floor(column / literal(self.step, Numeric)), Integer)

    def bounds(self, index: int) -> tuple[Decimal | None, Decimal | None]:
        """Half-open ``[low, high)``; ``None`` marks an open end."""
        if self.edges is not None:
            low = self.edges[index - 1] if index > 0 else None
            high = self.edges[index] if index < len(self.edges) else None
            return low, high
        assert self.step is not None
        return index * self.step, (index + 1) * self.step

    def _whole_step(self) -> bool:
        return self.step is not None and self.step == self.step.to_integral_value()

    def label(self, index: int) -> str:
        low, high = self.bounds(index)
        if low is None:
            return f"< {_fmt(high)}" if high is not None else "all"
        if high is None:
            return f"{_fmt(low)}+"
        if self.style == "floor":
            return f"{float(low):.1f}"
        if self.style == "inclusive" and self._whole_step():
            return f"{_fmt(low)}{DASH}{_fmt(high - 1)}"
        return f"{_fmt(low)}{DASH}{_fmt(high)}"


def scheme_for_step(step: Decimal, style: LabelStyle) -> BucketScheme:
    return BucketScheme(step=step, style=style)


def scheme_for_edges(edges: list[Decimal]) -> BucketScheme:
    return BucketScheme(edges=tuple(edges), style="range")
