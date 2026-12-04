import { describe, expect, it } from "vitest"
import { analyticsQueryResultSchema, analyticsQuerySchema, dashboardSchema, goalsSchema, healthReportSchema, insightsSchema } from "../../src/lib/api/schemas/analytics"
import { createMockApi } from "../mock-api"
import { FIXTURE_BOOKS, toApiBook } from "../books"
import { goals, healthReport, insights, seedDashboards } from "./content"
import { catalog, filterBooks, QueryError, runQuery } from "./engine"

const books = FIXTURE_BOOKS.map(toApiBook)
const NOW = new Date("2026-06-01T00:00:00Z")

describe("analytics engine (mock, real wire contract)", () => {
  it("serves the real catalog snapshot", () => {
    const c = catalog()
    expect(c.measures.map((m) => m.key)).toEqual(expect.arrayContaining(["books", "pages", "avg_rating", "live_value", "books_read"]))
    expect(c.dimensions.find((d) => d.key === "tag")?.type).toBe("multi_value")
    expect(c.widget_types).toHaveProperty("kpi")
  })

  it("counts books, with object columns and one drill filter per row", () => {
    const r = runQuery(books, { measures: ["books"], dimensions: ["read_status"] })
    expect(r.totals.books).toBe(books.length)
    expect(r.columns[0]).toMatchObject({ key: "read_status", kind: "dimension" })
    expect(r.drill).toHaveLength(r.rows.length)
    expect(r.drill[0].children[0]).toMatchObject({ field: "read_status", op: "eq" })
  })

  it("fans multi-value dimensions out (a book counts once per tag)", () => {
    const r = runQuery(books, { measures: ["books"], dimensions: ["tag"] })
    const tagTotal = books.reduce((n, b) => n + new Set(b.tags).size, 0)
    const named = r.rows.filter((row) => row.tag !== "Unknown").reduce((n, row) => n + Number(row.books), 0)
    expect(named).toBe(tagTotal)
  })

  it("keeps Unknown as a row whose drill is is_null", () => {
    const r = runQuery(books, { measures: ["books"], dimensions: ["series"] })
    const i = r.rows.findIndex((row) => row.series === "Unknown")
    expect(i).toBeGreaterThanOrEqual(0)
    expect(r.drill[i].children[0]).toMatchObject({ field: "series", op: "is_null" })
  })

  it("buckets numeric dimensions with range labels, gap filled in natural order", () => {
    const r = runQuery(books, { measures: ["books"], dimensions: ["pages"] })
    expect(r.rows.every((row) => /^\d+–\d+$|^Unknown$/.test(String(row.pages)))).toBe(true)
    const known = r.rows.filter((row) => row.pages !== "Unknown")
    expect(known[0].pages).toMatch(/^0–199|^\d+–/)
    expect(r.drill[0].children).toHaveLength(2)
  })

  it("gap-fills time series per period and labels periods by ISO start date", () => {
    const r = runQuery(books, { measures: ["books"], dimensions: ["added_at"], time_grain: "month", date_range: "last_12m" }, NOW)
    expect(r.rows).toHaveLength(12)
    expect(r.rows.every((row) => /^\d{4}-\d{2}-01$/.test(String(row.added_at)))).toBe(true)
    expect(r.meta.date_range).toMatchObject({ field: "added_at", to: "2026-06-01" })
    expect(r.drill[0].children[0]).toMatchObject({ op: "between" })
    expect(r.columns[0].grain).toBe("month")
  })

  it("gives whole-number drill values to every decade row, observed or gap-filled (as the backend does)", () => {
    const r = runQuery(books, { measures: ["books"], dimensions: ["published_decade"] })
    const values = r.drill.flatMap((g, i) => {
      const rule = g.children[0]
      return r.rows[i].published_decade !== "Unknown" && "value" in rule ? [rule.value] : []
    })
    expect(values.length).toBeGreaterThan(1)
    expect(values.every((v) => Number.isInteger(v))).toBe(true)
  })

  it("evaluates nested AND/OR filters", () => {
    const rare = filterBooks(books, { op: "and", children: [{ field: "rarity", op: "in", value: ["rare", "very_rare", "legendary"] }] })
    const either = filterBooks(books, {
      op: "or",
      children: [
        { field: "rarity", op: "in", value: ["rare", "very_rare", "legendary"] },
        { op: "and", children: [{ field: "read_status", op: "eq", value: "read" }, { field: "rating", op: "gte", value: 5 }] },
      ],
    })
    expect(rare.length).toBeGreaterThan(0)
    expect(either.length).toBeGreaterThanOrEqual(rare.length)
    expect(filterBooks(books, { op: "and", children: [{ field: "has_barcode", op: "eq", value: false }] }).every((b) => b.barcode === null)).toBe(true)
  })

  it("rejects unknown keys listing valid ones with a suggestion", () => {
    try {
      runQuery(books, { measures: ["bookz"] })
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(QueryError)
      const problem = (e as QueryError).details.errors[0]
      expect(problem.valid).toContain("books")
      expect(problem.suggestion).toBe("books")
    }
    expect(() => runQuery(books, { filter: { op: "and", children: [{ field: "zzz", op: "eq", value: 1 }] }, measures: ["books"] })).toThrow(QueryError)
  })

  it("requires a date range to compare, then returns range, rows and deltas", () => {
    expect(() => runQuery(books, { measures: ["books"], compare: "previous_period" })).toThrow(QueryError)
    const r = runQuery(books, { measures: ["books"], date_range: "last_12m", compare: "previous_year" }, NOW)
    expect(r.comparison?.range.from).toBe("2024-07-01")
    expect(r.comparison?.delta).toHaveProperty("books.abs")
  })

  it("returns data the contract schemas accept", () => {
    const query = analyticsQuerySchema.parse({ measures: ["books", "avg_rating"], dimensions: ["category"], date_range: "last_12m", compare: "previous_period" })
    expect(analyticsQueryResultSchema.safeParse(runQuery(books, query)).success).toBe(true)
    expect(insightsSchema.safeParse(insights(books)).success).toBe(true)
    expect(healthReportSchema.safeParse(healthReport(books)).success).toBe(true)
    expect(goalsSchema.safeParse(goals(books, { reading_target: 12, buying_target: null, buying_budget: 100 })).success).toBe(true)
  })

  it("every seed dashboard parses and every widget query is runnable", () => {
    const dashboards = seedDashboards()
    expect(dashboards).toHaveLength(5)
    for (const d of dashboards) {
      expect(dashboardSchema.safeParse(d).success, d.name).toBe(true)
      for (const w of d.widgets) {
        if (!w.query) continue
        expect(() => runQuery(books, analyticsQuerySchema.parse(w.query)), `${d.name}/${w.title}`).not.toThrow()
      }
    }
  })
})

describe("analytics routes (mock API)", () => {
  const api = createMockApi()
  const call = (method: string, pathname: string, body?: unknown, authed = false) =>
    api.handle({ method, pathname: `/api/v1${pathname}`, search: new URLSearchParams(), body: body ?? null, session: { authed } })

  it("serves query, drill-down, insights, health and dashboards", () => {
    expect(call("POST", "/analytics/query", { measures: ["books"], dimensions: ["category"] }).status).toBe(200)
    const drill = call("POST", "/analytics/books", { filter: { op: "and", children: [{ field: "read_status", op: "eq", value: "read" }] } })
    expect((drill.json as { items: unknown[] }).items.length).toBeGreaterThan(0)
    expect(call("GET", "/analytics/insights").status).toBe(200)
    expect(call("GET", "/analytics/health").status).toBe(200)
    const list = call("GET", "/dashboards").json as { id: string }[]
    expect(list).toHaveLength(5)
    expect(call("GET", `/dashboards/${list[0].id}`).status).toBe(200)
  })

  it("answers invalid queries with 422 invalid_query listing valid keys", () => {
    const res = call("POST", "/analytics/query", { measures: ["bogus"] })
    expect(res.status).toBe(422)
    expect(JSON.stringify(res.json)).toContain("invalid_query")
    expect(JSON.stringify(res.json)).toContain('"valid"')
  })

  it("requires auth for writes; goals accept null to clear", () => {
    expect(call("PUT", "/analytics/goals", { reading_target: 10 }).status).toBe(401)
    expect(call("PUT", "/analytics/goals", { reading_target: 10 }, true).status).toBe(200)
    const cleared = call("PUT", "/analytics/goals", { buying_budget: null }, true).json as { buying_spend: unknown }
    expect(cleared.buying_spend).toBeNull()
    expect(call("POST", "/dashboards", { name: "Mine", widgets: [] }).status).toBe(401)
    expect(call("POST", "/dashboards", { name: "Mine", widgets: [] }, true).status).toBe(201)
  })

  it("reorders, deletes and restores dashboards", () => {
    const fresh = createMockApi()
    const run = (method: string, pathname: string, body?: unknown) =>
      fresh.handle({ method, pathname: `/api/v1${pathname}`, search: new URLSearchParams(), body: body ?? null, session: { authed: true } })
    const list = run("GET", "/dashboards").json as { id: string; slug: string }[]
    const reordered = run("PUT", "/dashboards/order", { ids: [list[4].id] }).json as { id: string }[]
    expect(reordered[0].id).toBe(list[4].id)
    expect(run("DELETE", `/dashboards/${list[1].id}`).status).toBe(204)
    expect((run("GET", "/dashboards").json as unknown[]).length).toBe(4)
    expect((run("POST", "/dashboards/restore-defaults").json as { slug: string }[]).map((d) => d.slug)).toEqual([list[1].slug])
  })
})
