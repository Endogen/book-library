"""Query language and result envelopes of the analytics platform (ARCHITECTURE.md section 10).

Validation here is *structural* (types, shapes). Whether a measure / dimension / field key exists
is checked against the semantic layer by ``services.analytics.validation`` so the 422 can list the
valid keys.
"""

from datetime import date
from decimal import Decimal
from typing import Annotated, Any, Literal, get_args

from pydantic import (
    BaseModel,
    ConfigDict,
    Discriminator,
    Field,
    Tag,
    model_validator,
)

from booklib.schemas.book import BookSummary
from booklib.schemas.book_filters import SORT_KEYS, BookFilters

FilterOp = Literal[
    "eq", "neq", "in", "nin", "gt", "gte", "lt", "lte", "between", "contains", "is_null", "not_null"
]
FILTER_OPS: tuple[str, ...] = get_args(FilterOp)
TimeGrain = Literal["day", "week", "month", "quarter", "year"]
TIME_GRAINS: tuple[str, ...] = get_args(TimeGrain)
DatePreset = Literal["last_30d", "last_90d", "last_12m", "ytd", "all"]
DATE_PRESETS: tuple[str, ...] = get_args(DatePreset)
CompareMode = Literal["previous_period", "previous_year"]
COMPARE_MODES: tuple[str, ...] = get_args(CompareMode)
MAX_ROWS = 1000
MAX_MEASURES = 20
MAX_FILTER_DEPTH = 6
MAX_FILTER_NODES = 100


class FilterRule(BaseModel):
    """One predicate: ``{"field": "category", "op": "eq", "value": "Fiction"}``."""

    model_config = ConfigDict(extra="forbid")

    field: str = Field(min_length=1, max_length=64, description="Dimension or filter-field key")
    op: FilterOp
    value: Any = Field(default=None, description="Scalar, list (in/nin/between) or omitted")


def _node_kind(node: Any) -> str:
    if isinstance(node, dict):
        return "group" if "children" in node else "rule"
    return "group" if isinstance(node, FilterGroup) else "rule"


class FilterGroup(BaseModel):
    """Nested AND/OR tree. An empty group matches everything."""

    model_config = ConfigDict(extra="forbid")

    op: Literal["and", "or"] = "and"
    children: list[
        Annotated[
            Annotated[FilterRule, Tag("rule")] | Annotated["FilterGroup", Tag("group")],
            Discriminator(_node_kind),
        ]
    ] = []


FilterGroup.model_rebuild()
FilterNode = FilterRule | FilterGroup


class DateWindow(BaseModel):
    """Inclusive absolute date range (``YYYY-MM-DD``)."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    from_: date = Field(alias="from")
    to: date

    @model_validator(mode="after")
    def _ordered(self) -> "DateWindow":
        if self.to < self.from_:
            raise ValueError("date_range.to must not be before date_range.from")
        return self


DateRange = DatePreset | DateWindow


class SortSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")

    by: str = Field(description="A measure or dimension key that is part of the query")
    dir: Literal["asc", "desc"] | None = Field(
        default=None, description="Default: measures desc, dimensions asc"
    )


class BucketOverride(BaseModel):
    """Custom bucketing of a numeric dimension: fixed ``size`` or explicit ``edges``."""

    model_config = ConfigDict(extra="forbid")

    size: Decimal | None = Field(default=None, gt=0, description="Bucket width")
    edges: list[Decimal] | None = Field(
        default=None,
        min_length=2,
        max_length=50,
        description="Ascending thresholds: buckets are '< e0', [e0,e1), ... '>= last'",
    )

    @model_validator(mode="after")
    def _exactly_one(self) -> "BucketOverride":
        if (self.size is None) == (self.edges is None):
            raise ValueError("provide exactly one of 'size' or 'edges'")
        if self.edges is not None and any(
            a >= b for a, b in zip(self.edges, self.edges[1:], strict=False)
        ):
            raise ValueError("'edges' must be strictly ascending")
        return self


class AnalyticsQuery(BaseModel):
    """The one query shape used by the explorer, dashboards, insights and MCP."""

    model_config = ConfigDict(extra="forbid")

    measures: list[str] = Field(
        default_factory=lambda: ["books"], min_length=1, max_length=MAX_MEASURES
    )
    dimensions: list[str] = Field(default_factory=list, max_length=3)
    filter: FilterGroup = Field(default_factory=FilterGroup)
    book_filters: BookFilters | None = Field(
        default=None, description="The /books filter params, AND-ed with `filter`"
    )
    time_grain: TimeGrain | None = Field(default=None, description="Default: month")
    date_range: DatePreset | DateWindow | None = None
    date_field: str = Field(
        default="added_at", description="Temporal dimension `date_range` filters"
    )
    sort: list[SortSpec] = []
    limit: int = Field(default=MAX_ROWS, ge=1, description=f"Capped at {MAX_ROWS}")
    compare: CompareMode | None = None
    bucket_overrides: dict[str, BucketOverride] = {}
    gap_fill: bool = Field(default=True, description="Fill missing periods / buckets with zeros")


class ResolvedRange(BaseModel):
    field: str
    from_: date = Field(serialization_alias="from")
    to: date

    model_config = ConfigDict(populate_by_name=True)


class ColumnInfo(BaseModel):
    key: str
    label: str
    kind: Literal["dimension", "measure"]
    type: str
    unit: str | None = None
    format: str | None = None
    grain: str | None = None


class DeltaValue(BaseModel):
    abs: float | None
    pct: float | None


class Comparison(BaseModel):
    range: ResolvedRange
    rows: list[dict[str, Any]]
    totals: dict[str, Any]
    delta: dict[str, DeltaValue]


class QueryMeta(BaseModel):
    row_count: int
    truncated: bool
    limit: int
    elapsed_ms: float
    sql_ms: float
    cached: bool = False
    time_grain: str | None = None
    date_range: ResolvedRange | None = None


class QueryResult(BaseModel):
    columns: list[ColumnInfo]
    rows: list[dict[str, Any]]
    drill: list[FilterGroup] = Field(
        description="Parallel to `rows`: filter selecting that row's books (AND with `filter`)"
    )
    totals: dict[str, Any]
    comparison: Comparison | None = None
    meta: QueryMeta


class BooksQuery(BaseModel):
    """Drill-down: the same filter language, answered with a page of books."""

    model_config = ConfigDict(extra="forbid")

    filter: FilterGroup = Field(default_factory=FilterGroup)
    book_filters: BookFilters | None = None
    date_range: DatePreset | DateWindow | None = None
    date_field: str = "added_at"
    sort: str | None = Field(
        default=None,
        pattern=rf"^-?({'|'.join(SORT_KEYS)})$",
        description=f"One of {', '.join(SORT_KEYS)}; prefix '-' for descending",
    )
    limit: int = Field(default=50, ge=1, le=200)
    offset: int = Field(default=0, ge=0)


class BooksPage(BaseModel):
    items: list[BookSummary]
    total: int
    limit: int
    offset: int


# ----------------------------------------------------------------------------- catalog


class MeasureInfo(BaseModel):
    key: str
    label: str
    description: str
    unit: str
    format: str
    additive: bool
    polarity: Literal["up", "down", "neutral"]
    requires: list[str] = []


class DimensionInfo(BaseModel):
    key: str
    label: str
    description: str
    type: Literal["categorical", "numeric", "temporal", "multi_value"]
    value_kind: str
    filter_ops: list[str]
    values: list[str] | None = None
    buckets: dict[str, Any] | None = None
    time_grains: list[str] | None = None
    natural_order: bool = False


class FieldInfo(BaseModel):
    key: str
    label: str
    description: str
    value_kind: str
    filter_ops: list[str]
    values: list[str] | None = None


class CatalogResponse(BaseModel):
    measures: list[MeasureInfo]
    dimensions: list[DimensionInfo]
    fields: list[FieldInfo] = Field(description="Filter-only fields (not groupable)")
    filter_ops: list[str]
    time_grains: list[str]
    date_presets: list[str]
    compare_modes: list[str]
    limits: dict[str, int]
    widget_types: dict[str, dict[str, Any]]


# ----------------------------------------------------------------------------- insights

InsightSeverity = Literal["info", "positive", "attention", "warning"]


class Insight(BaseModel):
    id: str
    kind: str
    title: str
    text: str
    value: float | int | str | None = None
    severity: InsightSeverity = "info"
    priority: int = Field(ge=0, le=100, description="Higher = more interesting")
    filter: FilterGroup | None = Field(default=None, description="Drill-down filter")
    spark: list[float] | None = None


class InsightsResponse(BaseModel):
    items: list[Insight]
    total_books: int


# ----------------------------------------------------------------------------- health

HealthSeverity = Literal["info", "warning", "critical"]


class HealthCheck(BaseModel):
    key: str
    label: str
    description: str
    count: int
    severity: HealthSeverity
    filter: FilterGroup | None = None
    examples: list[str] = Field(default=[], max_length=5)


class HealthReport(BaseModel):
    total_books: int
    score: int | None = Field(description="Completeness 0-100 (None for an empty library)")
    checks: list[HealthCheck]


# ----------------------------------------------------------------------------- goals


class GoalsInput(BaseModel):
    """Partial update: omitted fields keep their value, ``null`` clears a goal."""

    model_config = ConfigDict(extra="forbid")

    reading_target: int | None = Field(default=None, gt=0, le=10000)
    buying_target: int | None = Field(default=None, gt=0, le=10000)
    buying_budget: Decimal | None = Field(default=None, gt=0, le=Decimal("100000000"))


class GoalProgress(BaseModel):
    target: float
    done: float
    pct: float
    expected_by_now: float
    projected: float | None
    status: Literal["done", "ahead", "on_track", "behind", "missed", "upcoming"]
    on_track: bool


class GoalsResponse(BaseModel):
    year: int
    reading_target: int | None
    buying_target: int | None
    buying_budget: float | None
    reading: GoalProgress | None
    buying_count: GoalProgress | None
    buying_spend: GoalProgress | None


# ----------------------------------------------------------------------------- legacy /stats


class StatsOverview(BaseModel):
    """Headline numbers for a (filtered) collection."""

    total_books: int
    total_pages: int
    authors: int
    series: int
    publishers: int
    languages: int
    rated_books: int
    avg_rating: float | None
    read_books: int
    unread_books: int
    spent: float
    live_value: float
    value_delta: float
    files: int


class StatsTopItem(BaseModel):
    name: str
    value: float | int | None


class StatsTop(BaseModel):
    by: str
    measure: str
    items: list[StatsTopItem]


class StatsBucket(BaseModel):
    label: str | int | float | bool | None
    value: float | int | None


class StatsDistribution(BaseModel):
    by: str
    measure: str
    buckets: list[StatsBucket]


class TopQuery(BookFilters):
    """``/stats/top`` params: the /books filters plus what to rank."""

    by: str = Field(default="author", description="Any catalog dimension")
    measure: str = Field(default="books", description="Any catalog measure")
    limit: Annotated[int, Field(ge=1, le=100)] = 10


class DistributionQuery(BookFilters):
    """``/stats/distribution`` params: the /books filters plus the axis."""

    by: str = Field(default="rating", description="Any catalog dimension")
    measure: str = Field(default="books", description="Any catalog measure")
    time_grain: TimeGrain | None = None
