import { z } from "zod"
import { bookSummarySchema } from "./book"

/**
 * Analytics contract (ARCHITECTURE section 5, "Analytics platform"). The foundation
 * only ships the catalog + generic query envelope; the analytics wave extends them.
 */
export const measureSchema = z.object({
  key: z.string(),
  label: z.string(),
  description: z.string().default(""),
  unit: z.string().nullable().default(null),
  format: z.string().nullable().default(null),
  requires: z.array(z.string()).optional(),
})
export const dimensionSchema = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum(["categorical", "numeric", "temporal", "multi_value"]),
  buckets: z.unknown().optional(),
})
export const analyticsCatalogSchema = z.object({
  measures: z.array(measureSchema),
  dimensions: z.array(dimensionSchema),
})
export type AnalyticsCatalog = z.infer<typeof analyticsCatalogSchema>

export const analyticsQueryResultSchema = z.object({
  columns: z.array(z.unknown()).default([]),
  rows: z.array(z.record(z.string(), z.unknown())).default([]),
  totals: z.record(z.string(), z.unknown()).default({}),
  comparison: z.unknown().optional(),
  meta: z
    .object({ row_count: z.number(), truncated: z.boolean(), sql_ms: z.number() })
    .partial()
    .default({}),
})
export type AnalyticsQueryResult = z.infer<typeof analyticsQueryResultSchema>

export const analyticsBooksSchema = z.object({ items: z.array(bookSummarySchema), total: z.number().optional() })
