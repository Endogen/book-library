import { z } from "zod"

/**
 * Analytics platform contract (ARCHITECTURE section 5 "Analytics platform", 8b).
 *
 * ASSUMPTIONS (the spec leaves these shapes open; reconcile with OpenAPI once the engine ships):
 * - `FilterGroup` is `{ op: "and" | "or", children: (FilterCondition | FilterGroup)[] }`.
 * - Insight / health / goals payloads are parsed loosely: unknown fields are kept, optional ones default.
 *
 * Keep this file free of imports other than `zod`: the mock server runs it directly under Node
 * (no bundler), where extensionless relative imports do not resolve.
 */

/* ----------------------------------------------------------- semantic layer */

export const measureSchema = z.looseObject({
  key: z.string(),
  label: z.string(),
  description: z.string().default(""),
  unit: z.string().nullable().default(null),
  format: z.string().nullable().default(null),
  requires: z.array(z.string()).optional(),
})
export type Measure = z.infer<typeof measureSchema>

export const DIMENSION_TYPES = ["categorical", "numeric", "temporal", "multi_value"] as const
export const dimensionSchema = z.looseObject({
  key: z.string(),
  label: z.string(),
  type: z.enum(DIMENSION_TYPES),
  buckets: z.unknown().optional(),
})
export type Dimension = z.infer<typeof dimensionSchema>

export const analyticsCatalogSchema = z.object({
  measures: z.array(measureSchema),
  dimensions: z.array(dimensionSchema),
})
export type AnalyticsCatalog = z.infer<typeof analyticsCatalogSchema>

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

/* -------------------------------------------------------------------- query */

export const TIME_GRAINS = ["day", "week", "month", "quarter", "year"] as const
export const DATE_PRESETS = ["last_30d", "ytd", "last_12m", "all"] as const
export const COMPARE_MODES = ["previous_period", "previous_year"] as const

export const dateRangeSchema = z.union([z.enum(DATE_PRESETS), z.object({ from: z.string(), to: z.string() })])
export type DateRange = z.infer<typeof dateRangeSchema>

export const analyticsQuerySchema = z.object({
  measures: z.array(z.string()).default([]),
  dimensions: z.array(z.string()).default([]),
  filter: filterGroupSchema.default(emptyGroup),
  time_grain: z.enum(TIME_GRAINS).optional(),
  date_range: dateRangeSchema.optional(),
  sort: z.array(z.object({ by: z.string(), dir: z.enum(["asc", "desc"]).default("desc") })).optional(),
  limit: z.number().int().positive().optional(),
  compare: z.enum(COMPARE_MODES).optional(),
  bucket_overrides: z.record(z.string(), z.unknown()).optional(),
})
/** Input form: what callers write (defaults optional). */
export type AnalyticsQuery = z.input<typeof analyticsQuerySchema>

const rowSchema = z.record(z.string(), z.unknown())
const totalsSchema = z.record(z.string(), z.unknown())

export const analyticsColumnSchema = z.union([
  z.string(),
  z.looseObject({ key: z.string(), label: z.string().optional(), kind: z.string().optional() }),
])

export const analyticsQueryResultSchema = z.object({
  columns: z.array(analyticsColumnSchema).default([]),
  rows: z.array(rowSchema).default([]),
  totals: totalsSchema.default({}),
  comparison: z
    .object({
      rows: z.array(rowSchema).default([]),
      totals: totalsSchema.default({}),
      delta: z.record(z.string(), z.unknown()).default({}),
    })
    .nullish(),
  meta: z
    .object({ row_count: z.number(), truncated: z.boolean(), sql_ms: z.number() })
    .partial()
    .default({}),
})
export type AnalyticsQueryResult = z.infer<typeof analyticsQueryResultSchema>

/** Column key of a result column, whichever form the engine used. */
export const columnKey = (col: z.infer<typeof analyticsColumnSchema>): string => (typeof col === "string" ? col : col.key)

/* ----------------------------------------------------------------- insights */

export const insightSchema = z.looseObject({
  id: z.string().optional(),
  kind: z.string().optional(),
  title: z.string(),
  body: z.string().default(""),
  value: z.union([z.number(), z.string()]).nullish(),
  tone: z.enum(["neutral", "positive", "negative", "attention"]).default("neutral"),
  rank: z.number().optional(),
  filter: filterGroupSchema.nullish(),
})
export type Insight = z.infer<typeof insightSchema>
export const insightsSchema = z.union([z.array(insightSchema), z.object({ items: z.array(insightSchema) }).transform((v) => v.items)])

/* ------------------------------------------------------------------- health */

export const healthCheckSchema = z.looseObject({
  key: z.string(),
  label: z.string(),
  count: z.number(),
  description: z.string().default(""),
  severity: z.enum(["info", "warning", "critical"]).default("info"),
  filter: filterGroupSchema.nullish(),
})
export type HealthCheck = z.infer<typeof healthCheckSchema>

export const healthReportSchema = z.looseObject({
  total_books: z.number().default(0),
  score: z.number().nullish(),
  checks: z.array(healthCheckSchema).default([]),
})
export type HealthReport = z.infer<typeof healthReportSchema>

/* -------------------------------------------------------------------- goals */

export const goalsSchema = z.looseObject({
  year: z.number().optional(),
  reading_target: z.number().nullish(),
  reading_done: z.number().default(0),
  buying_target: z.number().nullish(),
  buying_done: z.number().default(0),
})
export type Goals = z.infer<typeof goalsSchema>
export const goalsInputSchema = z.object({
  year: z.number().optional(),
  reading_target: z.number().nullable().optional(),
  buying_target: z.number().nullable().optional(),
})
export type GoalsInput = z.infer<typeof goalsInputSchema>

/* --------------------------------------------------------------- dashboards */

export const WIDGET_TYPES = [
  "kpi", "bar", "column", "line", "area", "pie", "donut", "treemap", "scatter",
  "heatmap", "histogram", "radar", "table", "pivot", "leaderboard", "insight", "text",
] as const
export type WidgetType = (typeof WIDGET_TYPES)[number]

export const widgetSchema = z.looseObject({
  id: z.string(),
  type: z.enum(WIDGET_TYPES),
  title: z.string().default(""),
  query: analyticsQuerySchema.optional(),
  viz: z.record(z.string(), z.unknown()).default({}),
  layout: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
})
export type Widget = z.infer<typeof widgetSchema>

export const dashboardSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  icon: z.string().nullish(),
  is_default: z.boolean().default(false),
  global_filter: filterGroupSchema.default(emptyGroup),
  date_range: dateRangeSchema.nullish(),
  widgets: z.array(widgetSchema).default([]),
})
export type Dashboard = z.infer<typeof dashboardSchema>
export const dashboardsSchema = z.array(dashboardSchema)

/** Body for creating/updating a dashboard (`id` assigned by the server on create). */
export const dashboardInputSchema = dashboardSchema.omit({ id: true }).partial({ is_default: true, global_filter: true })
export type DashboardInput = z.input<typeof dashboardInputSchema>
