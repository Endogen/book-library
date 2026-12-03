"""Builds the self-describing ``GET /analytics/catalog`` document from the registries."""

from booklib.schemas.analytics import (
    COMPARE_MODES,
    DATE_PRESETS,
    FILTER_OPS,
    MAX_FILTER_DEPTH,
    MAX_FILTER_NODES,
    MAX_MEASURES,
    MAX_ROWS,
    TIME_GRAINS,
    CatalogResponse,
    DimensionInfo,
    FieldInfo,
    MeasureInfo,
)
from booklib.services.analytics import widget_rules
from booklib.services.analytics.catalog import (
    DIMENSIONS,
    FIELDS,
    MEASURES,
    Dimension,
    Field,
    Measure,
)
from booklib.services.analytics.groupings import Bucketed
from booklib.services.analytics.kinds import KINDS


def _ops(field: Field) -> list[str]:
    return sorted(field.ops or KINDS[field.kind].ops)


def _measure(measure: Measure) -> MeasureInfo:
    return MeasureInfo(
        key=measure.key,
        label=measure.label,
        description=measure.description,
        unit=measure.unit,
        format=measure.format,
        additive=measure.additive,
        polarity=measure.polarity,  # type: ignore[arg-type]
        requires=list(measure.requires),
        owner_only=measure.owner_only,
    )


def _buckets(dimension: Dimension) -> dict[str, object] | None:
    grouping = dimension.grouping
    if not isinstance(grouping, Bucketed):
        return None
    fixed = grouping.step is not None
    return {
        "mode": "fixed" if fixed else "auto",
        "step": float(grouping.step) if fixed else None,
        "overridable": True,
        "override": "bucket_overrides: {<key>: {size: n} | {edges: [..]}}",
    }


def _dimension(dimension: Dimension) -> DimensionInfo:
    return DimensionInfo(
        key=dimension.key,
        label=dimension.label,
        description=dimension.description,
        type=dimension.type,  # type: ignore[arg-type]
        value_kind=dimension.kind,
        filter_ops=_ops(dimension),
        values=list(dimension.values) if dimension.values else None,
        buckets=_buckets(dimension),
        time_grains=list(TIME_GRAINS) if dimension.is_temporal else None,
        natural_order=dimension.grouping.ordered,
        owner_only=dimension.owner_only,
    )


def _field(field: Field) -> FieldInfo:
    return FieldInfo(
        key=field.key,
        label=field.label,
        description=field.description,
        value_kind=field.kind,
        filter_ops=_ops(field),
        values=list(field.values) if field.values else None,
        owner_only=field.owner_only,
    )


def build_catalog() -> CatalogResponse:
    return CatalogResponse(
        measures=[_measure(m) for m in MEASURES.values()],
        dimensions=[_dimension(d) for d in DIMENSIONS.values()],
        fields=[_field(f) for key, f in FIELDS.items() if key not in DIMENSIONS],
        filter_ops=list(FILTER_OPS),
        time_grains=list(TIME_GRAINS),
        date_presets=list(DATE_PRESETS),
        compare_modes=list(COMPARE_MODES),
        limits={
            "max_rows": MAX_ROWS,
            "max_measures": MAX_MEASURES,
            "max_dimensions": 3,
            "max_filter_depth": MAX_FILTER_DEPTH,
            "max_filter_nodes": MAX_FILTER_NODES,
        },
        widget_types=widget_rules.describe(),
    )
