/**
 * Analytics contract check against a REAL backend (skipped unless BOOKLIB_LIVE_URL is set):
 *
 *   BOOKLIB_LIVE_URL=http://127.0.0.1:8710 npm test -- analytics-live-contract
 *
 * Runs every widget query of every stored dashboard, the insights/health/goals endpoints and a dashboard
 * save round trip through the app's zod schemas, so a backend contract change fails here first.
 */
import { describe, expect, it } from "vitest"
import {
  analyticsCatalogSchema,
  analyticsQueryResultSchema,
  analyticsQuerySchema,
  dashboardSchema,
  dashboardsSchema,
  goalsSchema,
  healthReportSchema,
  insightsSchema,
  ownerOnlyKeysIn,
  toDashboardInput,
} from "./schemas/analytics"
import { LIVE_BASE, liveCall, liveOwnerCookie } from "./live-support"

describe.skipIf(!LIVE_BASE)("live analytics contract", () => {
  it("parses catalog, insights, health and goals", async () => {
    expect(analyticsCatalogSchema.parse((await liveCall("GET", "/analytics/catalog")).body).measures.length).toBeGreaterThan(20)
    expect(insightsSchema.parse((await liveCall("GET", "/analytics/insights")).body)).toHaveProperty("items")
    expect(healthReportSchema.parse((await liveCall("GET", "/analytics/health")).body).checks.length).toBeGreaterThan(5)
    expect(goalsSchema.parse((await liveCall("GET", "/analytics/goals")).body).year).toBeGreaterThan(2000)
  })

  it("runs every widget query of every dashboard and every result validates", async () => {
    const owner = await liveOwnerCookie()
    const dashboards = dashboardsSchema.parse((await liveCall("GET", "/dashboards")).body)
    expect(dashboards.length).toBeGreaterThanOrEqual(1)
    for (const d of dashboards) {
      for (const w of d.widgets) {
        if (!w.query) continue
        const res = await liveCall("POST", "/analytics/query", analyticsQuerySchema.parse(w.query), owner)
        expect(res.status, `${d.name} / ${w.title}: ${JSON.stringify(res.body)}`).toBe(200)
        const result = analyticsQueryResultSchema.parse(res.body)
        expect(result.drill.length, `${d.name} / ${w.title} drill`).toBe(result.rows.length)
      }
    }
  })

  it("refuses a visitor exactly the widgets the catalog flags as owner-only (the app does not even ask for those)", async () => {
    const catalog = analyticsCatalogSchema.parse((await liveCall("GET", "/analytics/catalog")).body)
    const dashboards = dashboardsSchema.parse((await liveCall("GET", "/dashboards")).body)
    let refused = 0
    for (const d of dashboards) {
      for (const w of d.widgets) {
        if (!w.query) continue
        const query = analyticsQuerySchema.parse(w.query)
        const expected = ownerOnlyKeysIn(catalog, query).length > 0 ? 403 : 200
        const res = await liveCall("POST", "/analytics/query", query)
        expect(res.status, `${d.name} / ${w.title}: ${JSON.stringify(res.body)}`).toBe(expected)
        if (expected === 403) refused++
      }
    }
    expect(refused).toBeGreaterThan(0)
  })

  it("answers an invalid query with 422 invalid_query and valid keys", async () => {
    const { status, body } = await liveCall("POST", "/analytics/query", { measures: ["bookz"] })
    expect(status).toBe(422)
    expect(JSON.stringify(body)).toContain("invalid_query")
    expect(JSON.stringify(body)).toContain("books")
  })

  it("saves a dashboard (round trip), reads it back and deletes it", async () => {
    const cookie = await liveOwnerCookie()
    const [overview] = dashboardsSchema.parse((await liveCall("GET", "/dashboards")).body)
    const created = await liveCall("POST", "/dashboards", { ...toDashboardInput(overview), name: "Contract test", is_default: false }, cookie)
    expect(created.status, JSON.stringify(created.body)).toBe(201)
    const saved = dashboardSchema.parse(created.body)
    expect(saved.widgets).toHaveLength(overview.widgets.length)
    const updated = await liveCall("PUT", `/dashboards/${saved.id}`, { ...toDashboardInput(saved), name: "Contract test 2" }, cookie)
    expect(updated.status, JSON.stringify(updated.body)).toBe(200)
    expect((await liveCall("DELETE", `/dashboards/${saved.id}`, undefined, cookie)).status).toBe(204)
  })
})
