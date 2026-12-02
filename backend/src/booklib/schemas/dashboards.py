"""Dashboards: a 12-column grid of widgets, each backed by an analytics query."""

import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from booklib.schemas.analytics import AnalyticsQuery, DatePreset, DateWindow, FilterGroup

GRID_COLUMNS = 12
MAX_WIDGETS = 40


class Layout(BaseModel):
    """Grid cell: ``x``/``w`` count columns (12 per row), ``y``/``h`` count rows."""

    model_config = ConfigDict(extra="forbid")

    x: int = Field(ge=0, lt=GRID_COLUMNS)
    y: int = Field(ge=0, le=1000)
    w: int = Field(ge=1, le=GRID_COLUMNS)
    h: int = Field(ge=1, le=40)

    @model_validator(mode="after")
    def _inside_grid(self) -> "Layout":
        if self.x + self.w > GRID_COLUMNS:
            raise ValueError(f"layout exceeds the {GRID_COLUMNS}-column grid (x + w <= 12)")
        return self


class _Widget(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(
        default_factory=lambda: uuid.uuid4().hex[:10],
        min_length=1,
        max_length=64,
        pattern=r"^[A-Za-z0-9_.:-]+$",
    )
    title: str = Field(default="", max_length=120)
    description: str | None = Field(default=None, max_length=300)
    layout: Layout
    viz: dict[str, Any] = Field(default_factory=dict, description="Type-specific options")


class _QueryWidget(_Widget):
    query: AnalyticsQuery


class KpiWidget(_QueryWidget):
    type: Literal["kpi"]


class BarWidget(_QueryWidget):
    type: Literal["bar"]


class ColumnWidget(_QueryWidget):
    type: Literal["column"]


class LineWidget(_QueryWidget):
    type: Literal["line"]


class AreaWidget(_QueryWidget):
    type: Literal["area"]


class PieWidget(_QueryWidget):
    type: Literal["pie"]


class DonutWidget(_QueryWidget):
    type: Literal["donut"]


class TreemapWidget(_QueryWidget):
    type: Literal["treemap"]


class ScatterWidget(_QueryWidget):
    type: Literal["scatter"]


class HeatmapWidget(_QueryWidget):
    type: Literal["heatmap"]


class HistogramWidget(_QueryWidget):
    type: Literal["histogram"]


class RadarWidget(_QueryWidget):
    type: Literal["radar"]


class TableWidget(_QueryWidget):
    type: Literal["table"]


class PivotWidget(_QueryWidget):
    type: Literal["pivot"]


class LeaderboardWidget(_QueryWidget):
    type: Literal["leaderboard"]


class InsightWidget(_Widget):
    type: Literal["insight"]


class TextWidget(_Widget):
    type: Literal["text"]


Widget = Annotated[
    KpiWidget
    | BarWidget
    | ColumnWidget
    | LineWidget
    | AreaWidget
    | PieWidget
    | DonutWidget
    | TreemapWidget
    | ScatterWidget
    | HeatmapWidget
    | HistogramWidget
    | RadarWidget
    | TableWidget
    | PivotWidget
    | LeaderboardWidget
    | InsightWidget
    | TextWidget,
    Field(discriminator="type"),
]


class DashboardInput(BaseModel):
    """Body of ``POST /dashboards`` and ``PUT /dashboards/{id}`` (full replace)."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=80)
    icon: str | None = Field(default=None, max_length=40)
    is_default: bool = False
    global_filter: FilterGroup = Field(default_factory=FilterGroup)
    date_range: DatePreset | DateWindow | None = None
    widgets: list[Widget] = Field(default_factory=list, max_length=MAX_WIDGETS)

    @model_validator(mode="after")
    def _unique_widget_ids(self) -> "DashboardInput":
        ids = [widget.id for widget in self.widgets]
        duplicates = sorted({i for i in ids if ids.count(i) > 1})
        if duplicates:
            raise ValueError(f"duplicate widget ids: {', '.join(duplicates)}")
        return self


class DashboardOut(DashboardInput):
    id: uuid.UUID
    slug: str | None = Field(description="Set for the built-in dashboards")
    builtin: bool
    position: int
    created_at: datetime
    updated_at: datetime


class DashboardOrder(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ids: list[uuid.UUID] = Field(min_length=1, max_length=200)
