"""Validates dashboards at save time: every widget's query against the catalog + its shape."""

from typing import Any

from booklib.schemas.analytics import AnalyticsQuery
from booklib.schemas.dashboards import DashboardInput, QueryWidget, Widget
from booklib.services.analytics.catalog import DIMENSIONS, TEMPORAL_DIMENSIONS
from booklib.services.analytics.groupings import Bucketed
from booklib.services.analytics.issues import QueryIssue, unknown_key
from booklib.services.analytics.validation import check_filter, check_query
from booklib.services.analytics.widget_rules import WIDGET_RULES, ShapeRule


def sparkline_query(query: AnalyticsQuery, spec: dict[str, Any]) -> AnalyticsQuery:
    """The trend query behind a KPI sparkline: same measure/filter, grouped by a time dimension."""
    update: dict[str, Any] = {"dimensions": [spec["dimension"]], "compare": None, "sort": []}
    if spec.get("time_grain"):
        update["time_grain"] = spec["time_grain"]
    return query.model_copy(update=update)


def widget_queries(widget: Widget) -> list[AnalyticsQuery]:
    """Every query the widget will run (its own plus the sparkline's)."""
    query = getattr(widget, "query", None)
    if query is None:
        return []
    spark = widget.viz.get("sparkline")
    return [query, sparkline_query(query, spark)] if isinstance(spark, dict) else [query]


def _bounds_issue(
    path: str, noun: str, actual: int, bounds: tuple[int, int], kind: str
) -> list[QueryIssue]:
    low, high = bounds
    if low <= actual <= high:
        return []
    wanted = f"exactly {low}" if low == high else f"{low}-{high}"
    return [QueryIssue(f"a '{kind}' widget needs {wanted} {noun}, got {actual}", path=path)]


def _first_dimension_issue(query: AnalyticsQuery, rule: ShapeRule, path: str) -> list[QueryIssue]:
    first = query.dimensions[0] if query.dimensions else None
    if rule.first_dimension is None or first not in DIMENSIONS:
        return []
    dimension = DIMENSIONS[first]
    fits = (
        dimension.is_temporal
        if rule.first_dimension == "temporal"
        else isinstance(dimension.grouping, Bucketed)
    )
    if fits:
        return []
    return [
        QueryIssue(f"the first dimension must be {rule.first_dimension}, got '{first}'", path=path)
    ]


def _shape_issues(query: AnalyticsQuery, kind: str, rule: ShapeRule, path: str) -> list[QueryIssue]:
    return [
        *_bounds_issue(
            f"{path}.query.dimensions", "dimensions", len(query.dimensions), rule.dimensions, kind
        ),
        *_bounds_issue(
            f"{path}.query.measures", "measures", len(query.measures), rule.measures, kind
        ),
        *_first_dimension_issue(query, rule, f"{path}.query.dimensions[0]"),
    ]


def _sparkline_issues(widget: Widget, path: str) -> list[QueryIssue]:
    spec = widget.viz.get("sparkline")
    if spec is None:
        return []
    if not isinstance(spec, dict) or spec.get("dimension") not in TEMPORAL_DIMENSIONS:
        shown = spec.get("dimension") if isinstance(spec, dict) else spec
        return [
            unknown_key(
                "temporal dimension",
                str(shown),
                TEMPORAL_DIMENSIONS,
                path=f"{path}.viz.sparkline.dimension",
            )
        ]
    return []


def _viz_issues(widget: Widget, path: str) -> list[QueryIssue]:
    if widget.type == "text" and not str(widget.viz.get("markdown", "")).strip():
        return [QueryIssue("a 'text' widget needs viz.markdown", path=f"{path}.viz.markdown")]
    if widget.type == "kpi":
        return _sparkline_issues(widget, path)
    return []


def check_widget(widget: Widget, index: int) -> list[QueryIssue]:
    path = f"widgets[{index}]"
    rule = WIDGET_RULES[widget.type]
    issues = _viz_issues(widget, path)
    if rule.needs_query:
        assert isinstance(widget, QueryWidget)  # WIDGET_RULES and the widget classes agree
        issues += [i.at(f"{path}.query") for i in check_query(widget.query)]
        issues += _shape_issues(widget.query, widget.type, rule, path)
    return issues


def check_dashboard(dashboard: DashboardInput) -> list[QueryIssue]:
    issues = check_filter(dashboard.global_filter, "global_filter")
    for index, widget in enumerate(dashboard.widgets):
        issues += check_widget(widget, index)
    return issues
