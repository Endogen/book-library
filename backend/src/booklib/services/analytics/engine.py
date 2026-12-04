"""The analytics query engine: validate, plan, compile, run, shape (+ totals, comparison)."""

import time
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Any

from sqlalchemy import Row, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import AppError
from booklib.schemas.analytics import (
    AnalyticsQuery,
    Comparison,
    QueryMeta,
    QueryResult,
    ResolvedRange,
)
from booklib.services.analytics import compiler, results, temporal
from booklib.services.analytics import plan as planning
from booklib.services.analytics.plan import Plan
from booklib.services.analytics.temporal import Window
from booklib.services.analytics.validation import validate_query

STATEMENT_TIMEOUT_MS = 5000


class QueryTimeout(AppError):
    status_code = 504
    code = "query_timeout"


async def apply_budget(session: AsyncSession, timeout_ms: int | None = None) -> None:
    """Per-request query budget: statements running longer are cancelled by PostgreSQL."""
    budget = int(timeout_ms or STATEMENT_TIMEOUT_MS)
    await session.execute(text(f"SET LOCAL statement_timeout = {budget}"))


def is_timeout(error: DBAPIError) -> bool:
    return type(error.orig).__name__ == "QueryCanceledError" or "statement timeout" in str(
        error.orig
    )


@dataclass
class Raw:
    rows: list[results.RawRow]
    totals: dict[str, Any]
    truncated: bool
    sql_ms: float


async def execute_timed(session: AsyncSession, statement: Any) -> tuple[Sequence[Row[Any]], float]:
    started = time.perf_counter()
    try:
        rows = (await session.execute(statement)).all()
    except DBAPIError as error:
        if is_timeout(error):
            raise QueryTimeout(
                f"The query exceeded the {STATEMENT_TIMEOUT_MS / 1000:g}s budget; narrow the "
                "filter or date_range, or reduce the dimensions"
            ) from error
        raise
    return rows, (time.perf_counter() - started) * 1000


async def fetch(session: AsyncSession, plan: Plan) -> Raw:
    rows, rows_ms = await execute_timed(session, compiler.compile_rows(plan))
    totals, totals_ms = await execute_timed(session, compiler.compile_totals(plan))
    truncated = len(rows) > plan.limit
    raw = results.to_raw(plan, rows[: plan.limit])
    if not truncated:
        raw = results.gap_fill(plan, raw)
    return Raw(raw, results.totals_dict(plan, totals[0]), truncated, rows_ms + totals_ms)


def _range(plan: Plan) -> ResolvedRange | None:
    if plan.window is None:
        return None
    return ResolvedRange(field=plan.query.date_field, from_=plan.window.start, to=plan.window.end)


async def _comparison(
    session: AsyncSession, query: AnalyticsQuery, current: Plan, totals: dict[str, Any]
) -> tuple[Comparison, float]:
    assert current.window is not None and query.compare is not None
    window = temporal.comparison_window(current.window, query.compare)
    plan = await planning.build_plan(session, query, window, current.schemes)
    raw = await fetch(session, plan)
    rows, _ = results.render(plan, raw.rows)
    comparison = Comparison(
        range=ResolvedRange(field=query.date_field, from_=window.start, to=window.end),
        rows=rows,
        totals=raw.totals,
        delta=results.deltas(totals, raw.totals),
    )
    return comparison, raw.sql_ms


def _meta(plan: Plan, raw: Raw, sql_ms: float, started: float, rows: int) -> QueryMeta:
    grain = plan.query.time_grain or planning.DEFAULT_GRAIN
    has_time = any(spec.dimension.is_temporal for spec in plan.dims)
    elapsed = (time.perf_counter() - started) * 1000
    return QueryMeta(
        row_count=rows,
        truncated=raw.truncated,
        limit=plan.limit,
        elapsed_ms=round(elapsed, 2),
        sql_ms=round(sql_ms, 2),
        time_grain=grain if has_time else None,
        date_range=_range(plan),
    )


async def run_query(
    session: AsyncSession, query: AnalyticsQuery, *, today: date | None = None
) -> QueryResult:
    """Validate and execute ``query`` (raises 422 ``invalid_query`` / 504 ``query_timeout``)."""
    started = time.perf_counter()
    validate_query(query)
    await apply_budget(session)
    window: Window | None = planning.resolve_window(query, today or date.today())
    plan = await planning.build_plan(session, query, window)
    raw = await fetch(session, plan)
    rows, drill = results.render(plan, raw.rows)
    comparison, extra_ms = None, 0.0
    if query.compare:
        comparison, extra_ms = await _comparison(session, query, plan, raw.totals)
    return QueryResult(
        columns=results.columns(plan),
        rows=rows,
        drill=drill,
        totals=raw.totals,
        comparison=comparison,
        meta=_meta(plan, raw, raw.sql_ms + extra_ms, started, len(rows)),
    )
