"""Compiles a Plan to a SQLAlchemy ``Select``. Only catalog expressions and bound values."""

from dataclasses import dataclass

from sqlalchemy import ColumnElement, Select, literal_column, select, true

from booklib.models import Book
from booklib.services.analytics.catalog import JOINS
from booklib.services.analytics.plan import DimSpec, Plan


@dataclass(frozen=True)
class SortItem:
    """``kind`` 'd' sorts by dimension ``index``, 'm' by measure ``index``."""

    kind: str
    index: int
    desc: bool


def effective_sort(plan: Plan) -> list[SortItem]:
    """The requested sort, else natural order; always completed by a deterministic tiebreak."""
    dims, measures = plan.query.dimensions, plan.query.measures
    items = [
        _explicit(spec.by, spec.dir, dims, measures) for spec in plan.query.sort
    ] or _default_sort(plan)
    seen = {(item.kind, item.index) for item in items}
    rest = [SortItem("d", i, False) for i in range(len(dims)) if ("d", i) not in seen]
    return [*items, *rest]


def _explicit(by: str, direction: str | None, dims: list[str], measures: list[str]) -> SortItem:
    if by in dims:
        return SortItem("d", dims.index(by), direction == "desc")
    return SortItem("m", measures.index(by), direction != "asc")


def _default_sort(plan: Plan) -> list[SortItem]:
    ordered = [SortItem("d", i, False) for i, d in enumerate(plan.dims) if d.grouping.ordered]
    return [*ordered, SortItem("m", 0, True)]


def _position(plan: Plan, item: SortItem) -> int:
    """1-based SELECT position of the sort target."""
    return item.index + 1 if item.kind == "d" else len(plan.dims) + item.index + 1


def _order_by(plan: Plan) -> list[ColumnElement]:
    clauses: list[ColumnElement] = []
    for item in effective_sort(plan):
        column: ColumnElement = literal_column(str(_position(plan, item)))
        clauses.append((column.desc() if item.desc else column.asc()).nulls_last())
    return clauses


def _dim_column(spec: DimSpec, index: int) -> ColumnElement:
    return spec.grouping.expr(spec.plan).label(f"d{index}")


def _from(statement: Select, plan: Plan, *, grouped: bool) -> Select:
    statement = statement.select_from(Book)
    required = {name for m in plan.measures for name in m.requires}
    for name in sorted(required):
        statement = JOINS[name](statement)
    if grouped:
        for spec in plan.dims:
            if spec.lateral is not None:
                statement = statement.join(spec.lateral, true(), isouter=True)
    return statement


def compile_rows(plan: Plan) -> Select:
    """One row per group of the query's dimensions; ``limit + 1`` rows to detect truncation."""
    columns = [_dim_column(spec, i) for i, spec in enumerate(plan.dims)]
    columns += [m.build().label(f"m{i}") for i, m in enumerate(plan.measures)]
    statement = _from(select(*columns), plan, grouped=True).where(*plan.conditions)
    if plan.dims:
        statement = statement.group_by(*(literal_column(str(i + 1)) for i in range(len(plan.dims))))
    return statement.order_by(*_order_by(plan)).limit(plan.limit + 1)


def compile_totals(plan: Plan) -> Select:
    """The same measures over the distinct filtered books (no dimensions, so no fan-out)."""
    columns = [m.build().label(f"m{i}") for i, m in enumerate(plan.measures)]
    return _from(select(*columns), plan, grouped=False).where(*plan.conditions)
