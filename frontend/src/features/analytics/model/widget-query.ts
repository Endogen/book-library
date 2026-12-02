/**
 * Turns a stored widget query into the query actually sent: the engine does not apply the dashboard's global filter,
 * date range or compare switch itself, so they are merged here, together with other widgets' cross-filter selections.
 */
import type { AnalyticsQuery, CompareMode, DateRange, FilterGroup, ResolvedQuery, Widget } from "@/lib/api/schemas/analytics"
import { andGroups } from "@/lib/filters/group"
import { crossFor, type CrossFilter } from "./cross-filter"
import type { CompareSwitch } from "./view-state"

export interface QueryContext {
  /** Dashboard-level filter (stored on the dashboard, edited in the filter bar). */
  filter: FilterGroup
  /** Range chosen in the date picker (URL); beats a widget's own range. */
  range: DateRange | null
  /** The dashboard's stored default range; used by widgets without their own. */
  defaultRange: DateRange | null
  compare: CompareSwitch
  cross: CrossFilter[]
}

const hasRange = (range: DateRange | null | undefined): range is DateRange => range !== null && range !== undefined && range !== "all"

function pickCompare(switchValue: CompareSwitch, own: CompareMode | null | undefined, range: DateRange | null | undefined): CompareMode | null {
  if (!hasRange(range) || switchValue === "none") return null
  return switchValue ?? own ?? null
}

export function resolveWidgetQuery(widget: Widget, ctx: QueryContext): AnalyticsQuery {
  const base = widget.query as ResolvedQuery
  const range = ctx.range ?? base.date_range ?? ctx.defaultRange ?? null
  return {
    ...base,
    filter: andGroups(base.filter, ctx.filter, ...crossFor(ctx.cross, widget.id)),
    date_range: range,
    compare: pickCompare(ctx.compare, base.compare, range),
  }
}

export interface Sparkline {
  dimension: string
  time_grain?: string
}

/** Trend query behind a KPI's sparkline: same scope, bucketed over time, no comparison. */
export function sparkQuery(query: AnalyticsQuery, spark: Sparkline): AnalyticsQuery {
  return {
    ...query,
    dimensions: [spark.dimension],
    time_grain: (spark.time_grain ?? "month") as AnalyticsQuery["time_grain"],
    compare: null,
    sort: [{ by: spark.dimension, dir: "asc" }],
    limit: 1000,
  }
}

export function readSparkline(viz: Record<string, unknown>): Sparkline | null {
  const s = viz.sparkline
  if (!s || typeof s !== "object") return null
  const { dimension, time_grain: grain } = s as Record<string, unknown>
  return typeof dimension === "string" ? { dimension, time_grain: typeof grain === "string" ? grain : undefined } : null
}
