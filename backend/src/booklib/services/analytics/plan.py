"""Turns a validated AnalyticsQuery into a resolved plan (catalog objects, conditions, buckets)."""

from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import ColumnElement, and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.selectable import LateralFromClause

from booklib.schemas.analytics import MAX_ROWS, AnalyticsQuery, BucketOverride
from booklib.services.analytics import buckets, filters, temporal
from booklib.services.analytics.buckets import LabelStyle
from booklib.services.analytics.catalog import DIMENSIONS, MEASURES, Dimension, Measure
from booklib.services.analytics.groupings import Bucketed, DimPlan, FanOut, Grouping
from booklib.services.analytics.temporal import Window

DEFAULT_GRAIN = "month"


@dataclass(frozen=True)
class DimSpec:
    """A dimension of the query together with its per-query settings."""

    dimension: Dimension
    plan: DimPlan
    lateral: LateralFromClause | None = None  # FROM item of a fan-out dimension

    @property
    def key(self) -> str:
        return self.dimension.key

    @property
    def grouping(self) -> Grouping:
        return self.dimension.grouping


@dataclass
class Plan:
    query: AnalyticsQuery
    measures: list[Measure]
    dims: list[DimSpec]
    window: Window | None
    conditions: list[ColumnElement]
    limit: int
    schemes: dict[str, buckets.BucketScheme] = field(default_factory=dict)


def _scheme_from_override(override: BucketOverride, style: LabelStyle) -> buckets.BucketScheme:
    if override.edges is not None:
        return buckets.scheme_for_edges(override.edges)
    assert override.size is not None
    return buckets.scheme_for_step(override.size, style)


async def _auto_scheme(
    session: AsyncSession, grouping: Bucketed, conditions: list[ColumnElement]
) -> buckets.BucketScheme:
    column = grouping.source()
    low, high = (
        await session.execute(select(func.min(column), func.max(column)).where(*conditions))
    ).one()
    if low is None:
        return buckets.scheme_for_step(grouping.minimum_step, grouping.style)
    step = buckets.nice_step(low, high, minimum=grouping.minimum_step)
    return buckets.scheme_for_step(step, grouping.style)


async def _scheme(
    session: AsyncSession,
    dimension: Dimension,
    query: AnalyticsQuery,
    conditions: list[ColumnElement],
) -> buckets.BucketScheme:
    grouping = dimension.grouping
    assert isinstance(grouping, Bucketed)
    override = query.bucket_overrides.get(dimension.key)
    if override is not None:
        return _scheme_from_override(override, grouping.style)
    if grouping.step is not None:
        return buckets.scheme_for_step(grouping.step, grouping.style)
    return await _auto_scheme(session, grouping, conditions)


def _lateral(dimension: Dimension, index: int) -> LateralFromClause:
    assert isinstance(dimension.grouping, FanOut)
    array = dimension.grouping.array()
    name = f"fan{index}"
    return func.unnest(array).table_valued("value").render_derived(name=name).lateral(name)


async def _dim_spec(
    session: AsyncSession,
    plan: "Plan",
    key: str,
    index: int,
    known: dict[str, buckets.BucketScheme],
) -> DimSpec:
    dimension = DIMENSIONS[key]
    query = plan.query
    scheme = known.get(key)
    if isinstance(dimension.grouping, Bucketed) and scheme is None:
        scheme = await _scheme(session, dimension, query, plan.conditions)
        plan.schemes[key] = scheme
    lateral = _lateral(dimension, index) if dimension.grouping.fan_out else None
    window = plan.window if key == query.date_field else None
    settings = DimPlan(
        grain=query.time_grain or DEFAULT_GRAIN,
        scheme=scheme,
        source=None if lateral is None else lateral.c.value,
        window=window,
    )
    return DimSpec(dimension, settings, lateral)


def window_condition(query: AnalyticsQuery, window: Window | None) -> list[ColumnElement]:
    if window is None:
        return []
    column = DIMENSIONS[query.date_field].column()
    return [and_(column >= window.start, column <= window.end)]


def row_limit(query: AnalyticsQuery) -> int:
    return min(query.limit, MAX_ROWS)


def resolve_window(query: AnalyticsQuery, today: date) -> Window | None:
    return temporal.resolve_range(query.date_range, today)


async def build_plan(
    session: AsyncSession,
    query: AnalyticsQuery,
    window: Window | None,
    known_schemes: dict[str, buckets.BucketScheme] | None = None,
) -> Plan:
    tree = filters.combine(query.filter, filters.from_book_filters(query.book_filters))
    conditions = [*filters.compile_group(tree), *window_condition(query, window)]
    plan = Plan(
        query=query,
        measures=[MEASURES[key] for key in query.measures],
        dims=[],
        window=window,
        conditions=conditions,
        limit=row_limit(query),
        schemes=dict(known_schemes or {}),
    )
    for index, key in enumerate(query.dimensions):
        plan.dims.append(await _dim_spec(session, plan, key, index, plan.schemes))
    return plan
