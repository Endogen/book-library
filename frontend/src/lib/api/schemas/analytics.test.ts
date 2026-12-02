import { describe, expect, it } from "vitest"
import catalogSnapshot from "../../../../fixtures/analytics/snapshots/catalog.json"
import dashboardsSnapshot from "../../../../fixtures/analytics/snapshots/dashboards.json"
import healthSnapshot from "../../../../fixtures/analytics/snapshots/health.json"
import insightsSnapshot from "../../../../fixtures/analytics/snapshots/insights.json"
import querySnapshot from "../../../../fixtures/analytics/snapshots/q1.json"
import {
  analyticsCatalogSchema,
  analyticsQueryResultSchema,
  analyticsQuerySchema,
  dashboardsSchema,
  healthReportSchema,
  insightsSchema,
  toDashboardInput,
  widgetSchema,
} from "./analytics"

/** The snapshots are verbatim responses of the real backend: these tests are the contract check. */
describe("analytics schemas against real backend responses", () => {
  it("parses the catalog", () => {
    const c = analyticsCatalogSchema.parse(catalogSnapshot)
    expect(c.measures.length).toBeGreaterThanOrEqual(25)
    expect(c.measures.find((m) => m.key === "avg_days_to_finish")?.polarity).toBe("down")
    expect(c.dimensions.find((d) => d.key === "pages")?.buckets?.mode).toBe("auto")
    expect(c.fields.map((f) => f.key)).toContain("title")
    expect(c.limits.max_dimensions).toBe(3)
  })

  it("parses a query result with comparison, drill and meta", () => {
    const r = analyticsQueryResultSchema.parse(querySnapshot)
    expect(r.columns[0]).toMatchObject({ kind: "dimension", grain: "month" })
    expect(r.drill).toHaveLength(r.rows.length)
    expect(r.comparison?.delta.books.pct).toBe(-17.65)
    expect(r.meta.date_range?.field).toBe("added_at")
  })

  it("parses insights, health and the five seed dashboards", () => {
    const insights = insightsSchema.parse(insightsSnapshot)
    expect(insights.items[0]).toMatchObject({ kind: "composition", severity: "info" })
    expect(healthReportSchema.parse(healthSnapshot).checks[0].examples).toEqual([])
    const dashboards = dashboardsSchema.parse(dashboardsSnapshot)
    expect(dashboards).toHaveLength(5)
    expect(dashboards.every((d) => d.widgets.every((w) => w.layout.w >= 1))).toBe(true)
  })

  it("round-trips a dashboard into a body the backend accepts (only known keys)", () => {
    const [overview] = dashboardsSchema.parse(dashboardsSnapshot)
    const body = toDashboardInput(overview)
    expect(Object.keys(body).sort()).toEqual(["date_range", "global_filter", "icon", "is_default", "name", "widgets"])
    const widget = body.widgets[0] as unknown as Record<string, unknown>
    expect(Object.keys(widget).sort()).toEqual(["description", "id", "layout", "query", "title", "type", "viz"])
  })
})

describe("analytics query schema", () => {
  it("defaults the filter to an empty AND group and validates nested groups", () => {
    const q = analyticsQuerySchema.parse({ measures: ["books"] })
    expect(q.filter).toEqual({ op: "and", children: [] })
    expect(
      analyticsQuerySchema.safeParse({
        measures: ["books"],
        filter: { op: "or", children: [{ op: "and", children: [{ field: "tag", op: "in", value: ["a"] }] }] },
      }).success,
    ).toBe(true)
    expect(analyticsQuerySchema.safeParse({ measures: ["books"], filter: { op: "and", children: [{ field: "x", op: "like" }] } }).success).toBe(false)
  })

  it("accepts date presets, explicit windows, bucket overrides and rejects junk", () => {
    expect(analyticsQuerySchema.safeParse({ date_range: "last_90d" }).success).toBe(true)
    expect(analyticsQuerySchema.safeParse({ date_range: { from: "2026-01-01", to: "2026-02-01" } }).success).toBe(true)
    expect(analyticsQuerySchema.safeParse({ bucket_overrides: { pages: { edges: [200, 400] } } }).success).toBe(true)
    expect(analyticsQuerySchema.safeParse({ date_range: "forever" }).success).toBe(false)
    expect(analyticsQuerySchema.safeParse({ limit: 5000 }).success).toBe(false)
  })

  it("rejects unknown widget types", () => {
    expect(widgetSchema.safeParse({ id: "w", type: "sankey", layout: { x: 0, y: 0, w: 1, h: 1 } }).success).toBe(false)
  })
})
