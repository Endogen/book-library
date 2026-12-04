import { z } from "zod"

/**
 * Analytics platform contract: the wire shapes of `backend/src/booklib/schemas/analytics.py` and
 * `schemas/dashboards.py` (ARCHITECTURE section 10 "Analytics platform as built").
 *
 * Keep this file free of imports other than `zod`: the mock server runs it directly under Node
 * (no bundler), where extensionless relative imports do not resolve.
 */

/* ----------------------------------------------------------- semantic layer */

export const measureSchema = z.looseObject({
  key: z.string(),
  label: z.string(),
  description: z.string().default(""),
  unit: z.string().default(""),
  format: z.string().default("integer"),
  additive: z.boolean().default(false),
  polarity: z.enum(["up", "down", "neutral"]).default("neutral"),
  requires: z.array(z.string()).default([]),
  owner_only: z.boolean().default(false),
})
export type Measure = z.infer<typeof measureSchema>

export const DIMENSION_TYPES = ["categorical", "numeric", "temporal", "multi_value"] as const
export type DimensionType = (typeof DIMENSION_TYPES)[number]

export const dimensionSchema = z.looseObject({
  key: z.string(),
  label: z.string(),
  description: z.string().default(""),
  type: z.enum(DIMENSION_TYPES),
  value_kind: z.string().default("text"),
  filter_ops: z.array(z.string()).default([]),
  values: z.array(z.string()).nullish(),
  buckets: z.record(z.string(), z.unknown()).nullish(),
  time_grains: z.array(z.string()).nullish(),
  natural_order: z.boolean().default(false),
  owner_only: z.boolean().default(false),
})
export type Dimension = z.infer<typeof dimensionSchema>

/** Filter-only field (searchable, not groupable). */
export const fieldInfoSchema = z.looseObject({
  key: z.string(),
  label: z.string(),
  description: z.string().default(""),
  value_kind: z.string().default("text"),
  filter_ops: z.array(z.string()).default([]),
  values: z.array(z.string()).nullish(),
  owner_only: z.boolean().default(false),
})
export type FieldInfo = z.infer<typeof fieldInfoSchema>

export const analyticsCatalogSchema = z.looseObject({
  measures: z.array(measureSchema),
  dimensions: z.array(dimensionSchema),
  fields: z.array(fieldInfoSchema).default([]),
  filter_ops: z.array(z.string()).default([]),
  time_grains: z.array(z.string()).default([]),
  date_presets: z.array(z.string()).default([]),
  compare_modes: z.array(z.string()).default([]),
  limits: z.record(z.string(), z.number()).default({}),
  widget_types: z.record(z.string(), z.unknown()).default({}),
})
export type AnalyticsCatalog = z.infer<typeof analyticsCatalogSchema>

/** What this viewer may build with: the backend answers a visitor who asks for an `owner_only` entry (spend, shelf, loans...) with 403. */
export function catalogForViewer(catalog: AnalyticsCatalog, authenticated: boolean): AnalyticsCatalog {
  if (authenticated) return catalog
  return {
    ...catalog,
    measures: catalog.measures.filter((m) => !m.owner_only),
    dimensions: catalog.dimensions.filter((d) => !d.owner_only),
    fields: catalog.fields.filter((f) => !f.owner_only),
  }
}

/* ------------------------------------------------------------ filter groups */

export const FILTER_OPS = ["eq", "neq", "in", "nin", "gt", "gte", "lt", "lte", "between", "contains", "is_null", "not_null"] as const
export type FilterOp = (typeof FILTER_OPS)[number]

export const filterConditionSchema = z.object({
  field: z.string(),
  op: z.enum(FILTER_OPS),
  value: z.unknown().optional(),
})
export type FilterCondition = z.infer<typeof filterConditionSchema>

export interface FilterGroup {
  op: "and" | "or"
  children: FilterNode[]
}
export type FilterNode = FilterCondition | FilterGroup

export const filterGroupSchema: z.ZodType<FilterGroup, FilterGroup> = z.lazy(() =>
  z.object({
    op: z.enum(["and", "or"]),
    children: z.array(z.union([filterConditionSchema, filterGroupSchema])),
  }),
)

export const isGroup = (node: FilterNode): node is FilterGroup => "children" in node
export const emptyGroup = (): FilterGroup => ({ op: "and", children: [] })

function filterFields(node: FilterNode): string[] {
  return isGroup(node) ? node.children.flatMap(filterFields) : [node.field]
}

/** The `owner_only` keys a query uses (sorted): a visitor would be refused with 403, so the page need not ask. */
export function ownerOnlyKeysIn(catalog: AnalyticsCatalog, query: { measures?: string[]; dimensions?: string[]; filter?: FilterGroup | null; date_field?: string }): string[] {
  const flagged = (entries: { key: string; owner_only: boolean }[]) => new Set(entries.filter((e) => e.owner_only).map((e) => e.key))
  const [measures, dimensions, fields] = [flagged(catalog.measures), flagged(catalog.dimensions), flagged(catalog.fields)]
  const used = [
    ...(query.measures ?? []).filter((k) => measures.has(k)),
    ...[...(query.dimensions ?? []), ...(query.date_field ? [query.date_field] : [])].filter((k) => dimensions.has(k)),
    ...(query.filter ? filterFields(query.filter) : []).filter((k) => fields.has(k) || dimensions.has(k)),
  ]
  return [...new Set(used)].sort()
}

/* -------------------------------------------------------------------- query */

export const TIME_GRAINS = ["day", "week", "month", "quarter", "year"] as const
export type TimeGrain = (typeof TIME_GRAINS)[number]
export const DATE_PRESETS = ["last_30d", "last_90d", "last_12m", "ytd", "all"] as const
export type DatePreset = (typeof DATE_PRESETS)[number]
export const COMPARE_MODES = ["previous_period", "previous_year"] as const
export type CompareMode = (typeof COMPARE_MODES)[number]

export const dateWindowSchema = z.object({ from: z.string(), to: z.string() })
export const dateRangeSchema = z.union([z.enum(DATE_PRESETS), dateWindowSchema])
export type DateRange = z.infer<typeof dateRangeSchema>

/** Pydantic serialises `Decimal` as a string ("50"); accept a number or a numeric string and read it as a number. */
const decimalValue = z
  .union([z.number(), z.string().trim().min(1).transform(Number)])
  .pipe(z.number().refine(Number.isFinite, "must be a finite number"))

/** Custom bucketing of a numeric dimension, as the UI writes and keeps it: a fixed `size` or explicit `edges`. */
export type BucketOverride = { size: number } | { edges: number[] }

/** The backend's `BucketOverride` on the wire: exactly one of `size`/`edges`, Decimals as strings, the other key `null`. */
const bucketOverrideWire = z
  .object({
    size: decimalValue.refine((v) => v > 0, "must be greater than 0").nullish(),
    edges: z.array(decimalValue).min(2).max(50).nullish(),
  })
  .refine((o) => (o.size == null) !== (o.edges == null), "provide exactly one of 'size' or 'edges'")
  .transform((o): BucketOverride => (o.size != null ? { size: o.size } : { edges: o.edges ?? [] }))

/**
 * Reads the wire form (`{"size": "50", "edges": null}`) into a `BucketOverride` (`{size: 50}`), which is also what a
 * request sends back. Typed by the normalised shape so callers write numbers; the wire form is still accepted.
 */
export const bucketOverrideSchema = z
  .custom<BucketOverride>((v) => bucketOverrideWire.safeParse(v).success, "provide exactly one of 'size' (> 0) or 'edges' (2 to 50 numbers)")
  .transform((v) => bucketOverrideWire.parse(v))

export const sortSpecSchema = z.object({ by: z.string(), dir: z.enum(["asc", "desc"]).nullish() })
export type SortSpec = z.infer<typeof sortSpecSchema>

export const analyticsQuerySchema = z.object({
  measures: z.array(z.string()).default(["books"]),
  dimensions: z.array(z.string()).default([]),
  filter: filterGroupSchema.default(emptyGroup),
  time_grain: z.enum(TIME_GRAINS).nullish(),
  date_range: dateRangeSchema.nullish(),
  date_field: z.string().optional(),
  sort: z.array(sortSpecSchema).default([]),
  limit: z.number().int().positive().optional(),
  compare: z.enum(COMPARE_MODES).nullish(),
  bucket_overrides: z.record(z.string(), bucketOverrideSchema).default({}),
  gap_fill: z.boolean().optional(),
  /** The `GET /books` parameters (`BookFilters`), for queries written by agents; the UI filters with `filter`. Passed through untouched so a stored widget round-trips. */
  book_filters: z.unknown().nullish(),
})
/** Input form: what callers write (defaults optional). */
export type AnalyticsQuery = z.input<typeof analyticsQuerySchema>
/** Output form: every default filled in (what a stored widget carries). */
export type ResolvedQuery = z.output<typeof analyticsQuerySchema>

const rowSchema = z.record(z.string(), z.unknown())
export type ResultRow = z.infer<typeof rowSchema>

export const columnSchema = z.looseObject({
  key: z.string(),
  label: z.string().default(""),
  kind: z.enum(["dimension", "measure"]),
  type: z.string().default(""),
  unit: z.string().nullish(),
  format: z.string().nullish(),
  grain: z.string().nullish(),
})
export type ResultColumn = z.infer<typeof columnSchema>

const resolvedRangeSchema = z.object({ field: z.string(), from: z.string(), to: z.string() })
export type ResolvedRange = z.infer<typeof resolvedRangeSchema>

export const deltaSchema = z.object({ abs: z.number().nullable(), pct: z.number().nullable() })
export type Delta = z.infer<typeof deltaSchema>

export const analyticsQueryResultSchema = z.object({
  columns: z.array(columnSchema).default([]),
  rows: z.array(rowSchema).default([]),
  drill: z.array(filterGroupSchema).default([]),
  totals: z.record(z.string(), z.unknown()).default({}),
  comparison: z
    .object({
      range: resolvedRangeSchema,
      rows: z.array(rowSchema).default([]),
      totals: z.record(z.string(), z.unknown()).default({}),
      delta: z.record(z.string(), deltaSchema).default({}),
    })
    .nullish(),
  meta: z
    .object({
      row_count: z.number().default(0),
      truncated: z.boolean().default(false),
      limit: z.number().optional(),
      elapsed_ms: z.number().default(0),
      sql_ms: z.number().default(0),
      cached: z.boolean().default(false),
      time_grain: z.string().nullish(),
      date_range: resolvedRangeSchema.nullish(),
    })
    .default({ row_count: 0, truncated: false, elapsed_ms: 0, sql_ms: 0, cached: false }),
})
export type AnalyticsQueryResult = z.infer<typeof analyticsQueryResultSchema>

/* ----------------------------------------------------------------- insights */

export const INSIGHT_SEVERITIES = ["info", "positive", "attention", "warning"] as const
export type InsightSeverity = (typeof INSIGHT_SEVERITIES)[number]

export const insightSchema = z.looseObject({
  id: z.string(),
  kind: z.string().default(""),
  title: z.string(),
  text: z.string().default(""),
  value: z.union([z.number(), z.string()]).nullish(),
  severity: z.enum(INSIGHT_SEVERITIES).default("info"),
  priority: z.number().default(0),
  filter: filterGroupSchema.nullish(),
  spark: z.array(z.number()).nullish(),
})
export type Insight = z.infer<typeof insightSchema>
export const insightsSchema = z.object({ items: z.array(insightSchema).default([]), total_books: z.number().default(0) })
export type InsightsResponse = z.infer<typeof insightsSchema>

/* ------------------------------------------------------------------- health */

export const HEALTH_SEVERITIES = ["info", "warning", "critical"] as const
export type HealthSeverity = (typeof HEALTH_SEVERITIES)[number]

export const healthCheckSchema = z.looseObject({
  key: z.string(),
  label: z.string(),
  description: z.string().default(""),
  count: z.number(),
  severity: z.enum(HEALTH_SEVERITIES).default("info"),
  filter: filterGroupSchema.nullish(),
  examples: z.array(z.string()).default([]),
})
export type HealthCheck = z.infer<typeof healthCheckSchema>

export const healthReportSchema = z.looseObject({
  total_books: z.number().default(0),
  score: z.number().nullish(),
  checks: z.array(healthCheckSchema).default([]),
})
export type HealthReport = z.infer<typeof healthReportSchema>

/* -------------------------------------------------------------------- goals */

export const GOAL_STATUSES = ["done", "ahead", "on_track", "behind", "missed", "upcoming"] as const
export type GoalStatus = (typeof GOAL_STATUSES)[number]

export const goalProgressSchema = z.object({
  target: z.number(),
  done: z.number(),
  pct: z.number(),
  expected_by_now: z.number(),
  projected: z.number().nullable(),
  status: z.enum(GOAL_STATUSES),
  on_track: z.boolean(),
})
export type GoalProgress = z.infer<typeof goalProgressSchema>

export const goalsSchema = z.object({
  year: z.number(),
  reading_target: z.number().nullable(),
  buying_target: z.number().nullable(),
  buying_budget: z.number().nullable(),
  reading: goalProgressSchema.nullable(),
  buying_count: goalProgressSchema.nullable(),
  buying_spend: goalProgressSchema.nullable(),
})
export type Goals = z.infer<typeof goalsSchema>

/** Partial update: omitted keeps, `null` clears. */
export const goalsInputSchema = z.object({
  reading_target: z.number().int().positive().nullable().optional(),
  buying_target: z.number().int().positive().nullable().optional(),
  buying_budget: z.number().positive().nullable().optional(),
})
export type GoalsInput = z.infer<typeof goalsInputSchema>

/* --------------------------------------------------------------- dashboards */

export const WIDGET_TYPES = [
  "kpi", "bar", "column", "line", "area", "pie", "donut", "treemap", "scatter",
  "heatmap", "histogram", "radar", "table", "pivot", "leaderboard", "insight", "text",
] as const
export type WidgetType = (typeof WIDGET_TYPES)[number]

export const layoutSchema = z.object({ x: z.number().int(), y: z.number().int(), w: z.number().int(), h: z.number().int() })
export type Layout = z.infer<typeof layoutSchema>

export const widgetSchema = z.looseObject({
  id: z.string(),
  type: z.enum(WIDGET_TYPES),
  title: z.string().default(""),
  description: z.string().nullish(),
  query: analyticsQuerySchema.optional(),
  viz: z.record(z.string(), z.unknown()).default({}),
  layout: layoutSchema,
})
export type Widget = z.infer<typeof widgetSchema>

export const dashboardSchema = z.looseObject({
  id: z.string(),
  slug: z.string().nullish(),
  builtin: z.boolean().default(false),
  position: z.number().default(0),
  name: z.string(),
  icon: z.string().nullish(),
  is_default: z.boolean().default(false),
  global_filter: filterGroupSchema.default(emptyGroup),
  date_range: dateRangeSchema.nullish(),
  widgets: z.array(widgetSchema).default([]),
  created_at: z.string().nullish(),
  updated_at: z.string().nullish(),
})
export type Dashboard = z.infer<typeof dashboardSchema>
export const dashboardsSchema = z.array(dashboardSchema)

/** Body of `POST /dashboards` and `PUT /dashboards/{id}` (full replace). */
export interface DashboardInput {
  name: string
  icon?: string | null
  is_default?: boolean
  global_filter?: FilterGroup
  date_range?: DateRange | null
  widgets: Widget[]
}

/** Strips server-only fields so a stored dashboard can be sent back as a full replace. */
export function toDashboardInput(d: Pick<Dashboard, "name" | "icon" | "is_default" | "global_filter" | "date_range" | "widgets">): DashboardInput {
  return {
    name: d.name,
    icon: d.icon ?? null,
    is_default: d.is_default,
    global_filter: d.global_filter,
    date_range: d.date_range ?? null,
    widgets: d.widgets.map(toWidgetInput),
  }
}

/** The backend forbids unknown widget keys; `viz`/`query` pass through, extras are dropped. */
export function toWidgetInput(w: Widget): Widget {
  const base = { id: w.id, type: w.type, title: w.title, description: w.description ?? null, viz: w.viz, layout: w.layout }
  return (w.query ? { ...base, query: w.query } : base) as Widget
}
