"""What query shape each dashboard widget type can render (data for validation + the catalog)."""

from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass(frozen=True)
class ShapeRule:
    description: str
    needs_query: bool = True
    dimensions: tuple[int, int] = (0, 3)  # min, max
    measures: tuple[int, int] = (1, 12)
    first_dimension: str | None = None  # "temporal" | "bucketed"
    viz: dict[str, str] = field(default_factory=dict)  # documented viz options


_COMMON_VIZ = {
    "colors": "list of CSS colours / palette tokens overriding the default series colours",
    "show_legend": "boolean",
    "show_values": "boolean: print values on marks",
}
_STACK = {"stacked": "boolean: stack series", "orientation": "vertical | horizontal"}

WIDGET_RULES: dict[str, ShapeRule] = {
    "kpi": ShapeRule(
        "One big number with optional delta vs the compared period and a sparkline",
        dimensions=(0, 0),
        measures=(1, 1),
        viz={
            "sparkline": "{dimension: temporal key, time_grain?} adds a trend line",
            "format": "override the measure format",
        },
    ),
    "bar": ShapeRule(
        "Horizontal bars per group",
        dimensions=(1, 2),
        measures=(1, 3),
        viz={**_COMMON_VIZ, **_STACK},
    ),
    "column": ShapeRule(
        "Vertical columns per group",
        dimensions=(1, 2),
        measures=(1, 3),
        viz={**_COMMON_VIZ, **_STACK},
    ),
    "line": ShapeRule(
        "Time series lines (first dimension must be temporal)",
        dimensions=(1, 2),
        measures=(1, 4),
        first_dimension="temporal",
        viz=_COMMON_VIZ,
    ),
    "area": ShapeRule(
        "Time series areas (first dimension must be temporal)",
        dimensions=(1, 2),
        measures=(1, 4),
        first_dimension="temporal",
        viz={**_COMMON_VIZ, "stacked": "boolean"},
    ),
    "pie": ShapeRule("Share of a whole", dimensions=(1, 1), measures=(1, 1), viz=_COMMON_VIZ),
    "donut": ShapeRule(
        "Share of a whole with a centre total", dimensions=(1, 1), measures=(1, 1), viz=_COMMON_VIZ
    ),
    "treemap": ShapeRule(
        "Nested rectangles sized by the measure",
        dimensions=(1, 2),
        measures=(1, 1),
        viz=_COMMON_VIZ,
    ),
    "scatter": ShapeRule(
        "One point per group: measure 1 = x, 2 = y, optional 3 = size",
        dimensions=(1, 1),
        measures=(2, 3),
        viz=_COMMON_VIZ,
    ),
    "heatmap": ShapeRule(
        "Grid of two dimensions coloured by the measure",
        dimensions=(2, 2),
        measures=(1, 1),
        viz={"scale": "sequential palette name"},
    ),
    "histogram": ShapeRule(
        "Distribution over a bucketed numeric dimension",
        dimensions=(1, 1),
        measures=(1, 1),
        first_dimension="bucketed",
        viz=_COMMON_VIZ,
    ),
    "radar": ShapeRule(
        "Profile across the groups of one dimension",
        dimensions=(1, 1),
        measures=(1, 6),
        viz=_COMMON_VIZ,
    ),
    "table": ShapeRule(
        "Plain data table", dimensions=(0, 3), measures=(1, 12), viz={"page_size": "rows per page"}
    ),
    "pivot": ShapeRule(
        "Pivot table: dimension 1 rows, dimension 2 columns",
        dimensions=(2, 3),
        measures=(1, 4),
        viz={"totals": "boolean"},
    ),
    "leaderboard": ShapeRule(
        "Ranked list with value bars",
        dimensions=(1, 1),
        measures=(1, 3),
        viz={"limit": "rows to show"},
    ),
    "insight": ShapeRule(
        "Automatically generated insights feed",
        needs_query=False,
        viz={"limit": "number of insights", "kinds": "restrict to insight kinds"},
    ),
    "text": ShapeRule("Markdown note", needs_query=False, viz={"markdown": "the text (required)"}),
}


def describe() -> dict[str, dict[str, Any]]:
    return {name: asdict(rule) for name, rule in WIDGET_RULES.items()}
