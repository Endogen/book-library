import { describe, expect, it } from "vitest"
import { analyticsQuerySchema, analyticsQueryResultSchema, healthReportSchema, insightsSchema } from "../../src/lib/api/schemas/analytics"
import { createMockApi } from "../mock-api"
import { FIXTURE_BOOKS, toApiBook } from "../books"
import { healthReport, insights, seedDashboards } from "./content"
import { catalog, filterBooks, QueryError, runQuery } from "./engine"

const books = FIXTURE_BOOKS.map(toApiBook)
const NOW = new Date("2026-06-01T00:00:00Z")

describe("analytics engine (mock)", () => {
  it("exposes a catalog of measures and dimensions", () => {
    const c = catalog()
    expect(c.measures.map((m) => m.key)).toEqual(expect.arrayContaining(["books", "pages", "avg_rating", "live_value", "read_pct"]))
    expect(c.dimensions.find((d) => d.key === "tag")?.type).toBe("multi_value")
  })

  it("counts books and agrees with the fixtures", () => {
    const r = runQuery(books, { measures: ["books"] })
    expect(r.totals.books).toBe(books.length)
    expect(r.rows[0].books).toBe(books.length)
  })

  it("fans multi-value dimensions out (a book counts once per tag)", () => {
    const r = runQuery(books, { measures: ["books"], dimensions: ["tag"] })
    const tagTotal = books.reduce((n, b) => n + new Set(b.tags).size, 0)
    expect(r.rows.reduce((n, row) => n + Number(row.books), 0)).toBe(tagTotal)
  })

  it("groups by a categorical dimension and sorts descending by the first measure", () => {
    const r = runQuery(books, { measures: ["books"], dimensions: ["read_status"] })
    const counts = r.rows.map((row) => Number(row.books))
    expect(counts).toEqual([...counts].sort((a, b) => b - a))
    expect(counts.reduce((a, b) => a + b, 0)).toBe(books.length)
  })

  it("buckets numeric dimensions and applies limit with truncation meta", () => {
    const r = runQuery(books, { measures: ["books"], dimensions: ["pages"], limit: 2 })
    expect(r.rows).toHaveLength(2)
    expect(r.meta.truncated).toBe(true)
    expect(r.rows.every((row) => /^(<\d+|\d+-\d+|\d+\+|Unknown)$/.test(String(row.pages)))).toBe(true)
  })

  it("buckets temporal dimensions by grain and skips books without a date", () => {
    const r = runQuery(books, { measures: ["books"], dimensions: ["finished_at"], time_grain: "year", sort: [{ by: "finished_at", dir: "asc" }] })
    expect(r.rows.every((row) => /^\d{4}$/.test(String(row.finished_at)))).toBe(true)
    expect(r.totals.books).toBe(books.length)
    const dated = books.filter((b) => b.read_date).length
    expect(r.rows.reduce((n, row) => n + Number(row.books), 0)).toBe(dated)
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

  it("rejects unknown keys listing the valid ones (agent-friendly 422)", () => {
    try {
      runQuery(books, { measures: ["nope"] })
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(QueryError)
      expect((e as QueryError).details.valid_measures).toContain("books")
    }
    expect(() => runQuery(books, { filter: { op: "and", children: [{ field: "zzz", op: "eq", value: 1 }] }, measures: ["books"] })).toThrow(QueryError)
  })

  it("computes a comparison with deltas", () => {
    const r = runQuery(books, { measures: ["books"], date_range: "last_12m", compare: "previous_year" }, NOW)
    expect(r.comparison).toBeDefined()
    expect(r.comparison?.delta).toHaveProperty("books")
  })

  it("returns data the contract schemas accept", () => {
    const query = analyticsQuerySchema.parse({ measures: ["books", "avg_rating"], dimensions: ["category"], compare: "previous_period" })
    expect(analyticsQueryResultSchema.safeParse(runQuery(books, query)).success).toBe(true)
    expect(insightsSchema.safeParse(insights(books)).success).toBe(true)
    expect(healthReportSchema.safeParse(healthReport(books)).success).toBe(true)
  })

  it("every seed dashboard widget query is runnable", () => {
    for (const d of seedDashboards()) {
      for (const w of d.widgets) {
        const parsed = analyticsQuerySchema.parse(w.query)
        if (parsed.measures.length) expect(() => runQuery(books, parsed), `${d.id}/${w.title}`).not.toThrow()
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
    expect((call("GET", "/dashboards").json as unknown[]).length).toBe(5)
    expect(call("GET", "/dashboards/overview").status).toBe(200)
  })

  it("answers invalid queries with a 422 that lists valid keys", () => {
    const res = call("POST", "/analytics/query", { measures: ["bogus"] })
    expect(res.status).toBe(422)
    expect(JSON.stringify(res.json)).toContain("valid_measures")
  })

  it("requires auth for writes", () => {
    expect(call("PUT", "/analytics/goals", { reading_target: 10 }).status).toBe(401)
    expect(call("PUT", "/analytics/goals", { reading_target: 10 }, true).status).toBe(200)
    expect(call("POST", "/dashboards", { name: "Mine", widgets: [] }).status).toBe(401)
    expect(call("POST", "/dashboards", { name: "Mine", widgets: [] }, true).status).toBe(201)
  })
})
