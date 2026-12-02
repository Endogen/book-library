import { describe, expect, it } from "vitest"
import {
  analyticsCatalogSchema,
  analyticsQueryResultSchema,
  analyticsQuerySchema,
  columnKey,
  dashboardSchema,
  healthReportSchema,
  insightsSchema,
  widgetSchema,
} from "./analytics"

describe("analytics schemas", () => {
  it("parses a catalog and keeps engine extras", () => {
    const c = analyticsCatalogSchema.parse({
      measures: [{ key: "books", label: "Books", unit: "count", extra: 1 }],
      dimensions: [{ key: "pages", label: "Pages", type: "numeric", buckets: [0, 100, 300] }],
    })
    expect(c.measures[0].description).toBe("")
    expect((c.measures[0] as Record<string, unknown>).extra).toBe(1)
    expect(c.dimensions[0].type).toBe("numeric")
  })

  it("rejects unknown dimension types", () => {
    expect(analyticsCatalogSchema.safeParse({ measures: [], dimensions: [{ key: "x", label: "X", type: "weird" }] }).success).toBe(false)
  })

  it("defaults the query filter to an empty AND group and validates nested groups", () => {
    const q = analyticsQuerySchema.parse({ measures: ["books"] })
    expect(q.filter).toEqual({ op: "and", children: [] })
    const nested = analyticsQuerySchema.safeParse({
      measures: ["books"],
      filter: { op: "or", children: [{ op: "and", children: [{ field: "tag", op: "in", value: ["a"] }] }] },
    })
    expect(nested.success).toBe(true)
    expect(analyticsQuerySchema.safeParse({ measures: ["books"], filter: { op: "and", children: [{ field: "x", op: "like" }] } }).success).toBe(false)
  })

  it("accepts date presets and explicit ranges", () => {
    expect(analyticsQuerySchema.safeParse({ date_range: "ytd" }).success).toBe(true)
    expect(analyticsQuerySchema.safeParse({ date_range: { from: "2026-01-01", to: "2026-02-01" } }).success).toBe(true)
    expect(analyticsQuerySchema.safeParse({ date_range: "forever" }).success).toBe(false)
  })

  it("parses a result with comparison and string or object columns", () => {
    const r = analyticsQueryResultSchema.parse({
      columns: ["category", { key: "books", label: "Books" }],
      rows: [{ category: "Fiction", books: 3 }],
      totals: { books: 3 },
      comparison: { rows: [], totals: { books: 2 }, delta: { books: 1 } },
      meta: { row_count: 1 },
    })
    expect(r.columns.map(columnKey)).toEqual(["category", "books"])
    expect(r.comparison?.delta).toEqual({ books: 1 })
  })

  it("tolerates both array and {items} insight envelopes", () => {
    const item = { title: "62% are Fiction", filter: { op: "and", children: [{ field: "category", op: "eq", value: "Fiction" }] } }
    expect(insightsSchema.parse([item])[0].tone).toBe("neutral")
    expect(insightsSchema.parse({ items: [item] })).toHaveLength(1)
  })

  it("parses health reports and dashboards with widgets", () => {
    expect(healthReportSchema.parse({ checks: [{ key: "no_barcode", label: "No barcode", count: 14 }] }).checks[0].severity).toBe("info")
    const d = dashboardSchema.parse({
      id: "d1",
      name: "Overview",
      widgets: [{ id: "w1", type: "kpi", title: "Books", query: { measures: ["books"] }, layout: { x: 0, y: 0, w: 3, h: 2 } }],
    })
    expect(d.global_filter.children).toEqual([])
    expect(d.widgets[0].query?.filter.op).toBe("and")
    expect(widgetSchema.safeParse({ id: "w", type: "sankey", layout: { x: 0, y: 0, w: 1, h: 1 } }).success).toBe(false)
  })
})
