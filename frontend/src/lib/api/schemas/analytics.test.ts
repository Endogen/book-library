import { describe, expect, it } from "vitest"
import catalogSnapshot from "../../../../fixtures/analytics/snapshots/catalog.json"
import dashboardsSnapshot from "../../../../fixtures/analytics/snapshots/dashboards.json"
import healthSnapshot from "../../../../fixtures/analytics/snapshots/health.json"
import insightsSnapshot from "../../../../fixtures/analytics/snapshots/insights.json"
import querySnapshot from "../../../../fixtures/analytics/snapshots/q1.json"
import {
  catalogForViewer,
  ownerOnlyKeysIn,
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
    expect(analyticsQuerySchema.safeParse({ limit: 0 }).success).toBe(false)
  })

  it("reads bucket overrides and limits the way the backend stores them", () => {
    // BucketOverride.size/edges are Decimal: serialised as strings, the unused one as null; limit has no upper bound.
    const q = analyticsQuerySchema.parse({
      limit: 5000,
      bucket_overrides: { pages: { size: "50", edges: null }, price: { size: null, edges: ["10", "20.5"] } },
    })
    expect(q.limit).toBe(5000)
    // Normalised to what the UI writes, which is also what a request sends back (the backend accepts numbers).
    expect(q.bucket_overrides).toEqual({ pages: { size: 50 }, price: { edges: [10, 20.5] } })
    const stored = [{ id: "d", name: "D", widgets: [{ id: "w", type: "histogram", layout: { x: 0, y: 0, w: 6, h: 4 }, query: q }] }]
    expect(dashboardsSchema.safeParse(JSON.parse(JSON.stringify(stored))).success).toBe(true)
  })

  it("rejects bucket overrides the backend would refuse", () => {
    const bad = (o: unknown) => analyticsQuerySchema.safeParse({ bucket_overrides: { pages: o } }).success
    expect(bad({ size: "50", edges: ["1", "2"] })).toBe(false)
    expect(bad({ size: null, edges: null })).toBe(false)
    expect(bad({ size: "0" })).toBe(false)
    expect(bad({ size: "abc" })).toBe(false)
    expect(bad({ edges: [1] })).toBe(false)
  })

  it("rejects unknown widget types", () => {
    expect(widgetSchema.safeParse({ id: "w", type: "sankey", layout: { x: 0, y: 0, w: 1, h: 1 } }).success).toBe(false)
  })
})

describe("catalogForViewer", () => {
  const catalog = analyticsCatalogSchema.parse({
    measures: [{ key: "books", label: "Books" }, { key: "spent", label: "Spent", owner_only: true }],
    dimensions: [{ key: "author", label: "Author", type: "categorical" }, { key: "location", label: "Location", type: "categorical", owner_only: true }],
    fields: [{ key: "title", label: "Title" }, { key: "notes", label: "Notes", owner_only: true }],
  })

  it("reads the owner_only flag of every entry, false when the backend says nothing", () => {
    expect(catalog.measures.map((m) => m.owner_only)).toEqual([false, true])
    expect(catalog.dimensions.map((d) => d.owner_only)).toEqual([false, true])
    expect(catalog.fields.map((f) => f.owner_only)).toEqual([false, true])
  })

  it("takes the owner's private measures, dimensions and fields out for a visitor, and leaves the owner everything", () => {
    const visitor = catalogForViewer(catalog, false)
    expect(visitor.measures.map((m) => m.key)).toEqual(["books"])
    expect(visitor.dimensions.map((d) => d.key)).toEqual(["author"])
    expect(visitor.fields.map((f) => f.key)).toEqual(["title"])
    expect(catalogForViewer(catalog, true)).toBe(catalog)
  })
})

describe("ownerOnlyKeysIn", () => {
  const catalog = analyticsCatalogSchema.parse({
    measures: [{ key: "books", label: "Books" }, { key: "spent", label: "Spent", owner_only: true }],
    dimensions: [{ key: "author", label: "Author", type: "categorical" }, { key: "location", label: "Location", type: "categorical", owner_only: true }],
    fields: [{ key: "title", label: "Title" }, { key: "lent_to", label: "Lent to", owner_only: true }],
  })

  it("finds nothing private in a public question", () => {
    expect(ownerOnlyKeysIn(catalog, { measures: ["books"], dimensions: ["author"] })).toEqual([])
  })

  it("finds the private measures, dimensions, filter fields (also nested) and date field a query uses", () => {
    const query = {
      measures: ["books", "spent"],
      dimensions: ["location"],
      filter: { op: "and" as const, children: [{ field: "title", op: "contains" as const, value: "a" }, { op: "or" as const, children: [{ field: "lent_to", op: "not_null" as const }] }] },
      date_field: "location",
    }
    expect(ownerOnlyKeysIn(catalog, query)).toEqual(["lent_to", "location", "spent"])
  })
})
