"""Raw SQL rows -> typed result: number normalisation, gap-filling, ordering, labels, drill-down."""

from collections.abc import Iterable, Sequence
from decimal import Decimal
from functools import partial
from itertools import product
from math import prod
from typing import Any

from booklib.schemas.analytics import ColumnInfo, DeltaValue, FilterGroup, FilterRule
from booklib.services.analytics.compiler import SortItem, effective_sort
from booklib.services.analytics.groupings import UNKNOWN
from booklib.services.analytics.plan import Plan

MAX_FILLED_ROWS = 5000
RawRow = tuple[tuple[Any, ...], tuple[Any, ...]]  # (dimension values, measure values)


def number(value: Any) -> Any:
    """JSON-friendly numbers: Decimal -> float, floats rounded to 4 places."""
    if isinstance(value, Decimal):
        value = float(value)
    return round(value, 4) if isinstance(value, float) else value


def to_raw(plan: Plan, rows: Iterable[Sequence[Any]]) -> list[RawRow]:
    count = len(plan.dims)
    raw = []
    for row in rows:
        dims = tuple(
            None if value is None else spec.grouping.normalise(value)
            for spec, value in zip(plan.dims, row[:count], strict=True)
        )
        raw.append((dims, tuple(number(value) for value in row[count:])))
    return raw


# --------------------------------------------------------------------------- ordering


def _sort_value(plan: Plan, item: SortItem, row: RawRow) -> Any:
    if item.kind == "m":
        return row[1][item.index]
    value = row[0][item.index]
    return None if value is None else plan.dims[item.index].grouping.sort_key(value)


def sort_rows(plan: Plan, rows: list[RawRow]) -> list[RawRow]:
    """Stable multi-key sort mirroring the SQL ORDER BY (NULLs last in either direction)."""
    for item in reversed(effective_sort(plan)):
        present = [r for r in rows if _sort_value(plan, item, r) is not None]
        missing = [r for r in rows if _sort_value(plan, item, r) is None]
        present.sort(key=partial(_sort_value, plan, item), reverse=item.desc)
        rows = present + missing
    return rows


# --------------------------------------------------------------------------- gap filling


def _sorted_by_measure(plan: Plan) -> bool:
    return any(spec.by in plan.query.measures for spec in plan.query.sort)


def _domains(plan: Plan, raw: list[RawRow]) -> dict[int, list[Any]]:
    """Complete value domain of every dimension that has one (periods, buckets, weekdays, ...)."""
    domains = {}
    for index, spec in enumerate(plan.dims):
        observed = [dims[index] for dims, _ in raw if dims[index] is not None]
        domain = spec.grouping.domain(observed, spec.plan)
        if domain is None:
            continue
        has_unknown = any(dims[index] is None for dims, _ in raw)
        domains[index] = [*domain, None] if has_unknown else domain
    return domains


def _combinations(
    plan: Plan, raw: list[RawRow], domains: dict[int, list[Any]]
) -> list[tuple] | None:
    """Full dimension tuples: observed combos of other dims x the product of the domains.

    None when that is more than ``MAX_FILLED_ROWS``: counted first, because three day-grain
    dimensions can multiply to a billion tuples (a public query must not be able to build them).
    """
    free = [i for i in range(len(plan.dims)) if i not in domains]
    observed = list(dict.fromkeys(tuple(dims[i] for i in free) for dims, _ in raw))
    if not free:
        observed = [()]  # only domain dimensions: fill them even when nothing matched
    if len(observed) * prod(len(domain) for domain in domains.values()) > MAX_FILLED_ROWS:
        return None
    combos = []
    for others in observed:
        for filled in product(*(domains[i] for i in sorted(domains))):
            values: list[Any] = [None] * len(plan.dims)
            for position, i in enumerate(free):
                values[i] = others[position]
            for position, i in enumerate(sorted(domains)):
                values[i] = filled[position]
            combos.append(tuple(values))
    return combos


def gap_fill(plan: Plan, raw: list[RawRow]) -> list[RawRow]:
    if not plan.query.gap_fill or _sorted_by_measure(plan):
        return raw
    domains = _domains(plan, raw)
    if not domains:
        return raw
    combos = _combinations(plan, raw, domains)
    if combos is None:
        return raw
    known = {dims for dims, _ in raw}
    blank = tuple(0 if m.additive else None for m in plan.measures)
    extra = [(combo, blank) for combo in combos if combo not in known]
    return sort_rows(plan, [*raw, *extra]) if extra else raw


# --------------------------------------------------------------------------- output


def _label(plan: Plan, index: int, value: Any) -> Any:
    spec = plan.dims[index]
    return UNKNOWN if value is None else spec.grouping.label(value, spec.plan)


def _drill_rules(plan: Plan, dims: tuple[Any, ...]) -> list[FilterRule]:
    rules: list[FilterRule] = []
    for spec, value in zip(plan.dims, dims, strict=True):
        if value is None:
            rules.append(FilterRule(field=spec.key, op="is_null"))
        else:
            rules += spec.grouping.drill(spec.key, value, spec.plan)
    return rules


def render(plan: Plan, raw: list[RawRow]) -> tuple[list[dict[str, Any]], list[FilterGroup]]:
    keys = plan.query.measures
    rows, drill = [], []
    for dims, values in raw:
        row = {
            spec.key: _label(plan, i, value)
            for i, (spec, value) in enumerate(zip(plan.dims, dims, strict=True))
        }
        row.update(zip(keys, values, strict=True))
        rows.append(row)
        drill.append(FilterGroup(op="and", children=[*_drill_rules(plan, dims)]))
    return rows, drill


def totals_dict(plan: Plan, row: Sequence[Any]) -> dict[str, Any]:
    return dict(zip(plan.query.measures, (number(v) for v in row), strict=True))


def columns(plan: Plan) -> list[ColumnInfo]:
    dims = [
        ColumnInfo(
            key=s.key,
            label=s.dimension.label,
            kind="dimension",
            type=s.dimension.type,
            grain=s.plan.grain if s.dimension.is_temporal else None,
        )
        for s in plan.dims
    ]
    measures = [
        ColumnInfo(
            key=m.key, label=m.label, kind="measure", type="number", unit=m.unit, format=m.format
        )
        for m in plan.measures
    ]
    return [*dims, *measures]


def deltas(current: dict[str, Any], previous: dict[str, Any]) -> dict[str, DeltaValue]:
    return {key: _delta(current[key], previous.get(key)) for key in current}


def _delta(now: Any, before: Any) -> DeltaValue:
    if now is None or before is None:
        return DeltaValue(abs=None, pct=None)
    change = round(now - before, 4)
    pct = round(change / abs(before) * 100, 2) if before else None
    return DeltaValue(abs=change, pct=pct)
