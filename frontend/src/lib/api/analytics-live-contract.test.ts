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

const BASE = process.env.BOOKLIB_LIVE_URL?.replace(/\/$/, "")
const PASSWORD = process.env.BOOKLIB_LIVE_PASSWORD ?? "codex-dev-password"

async function call(method: string, path: string, body?: unknown, cookie?: string) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json().catch(() => null)) as unknown, headers: res.headers }
}

async function login(): Promise<string> {
  const res = await call("POST", "/auth/login", { password: PASSWORD })
  return res.headers.get("set-cookie")?.split(";")[0] ?? ""
}

describe.skipIf(!BASE)("live analytics contract", () => {
  it("parses catalog, insights, health and goals", async () => {
    expect(analyticsCatalogSchema.parse((await call("GET", "/analytics/catalog")).body).measures.length).toBeGreaterThan(20)
    expect(insightsSchema.parse((await call("GET", "/analytics/insights")).body)).toHaveProperty("items")
    expect(healthReportSchema.parse((await call("GET", "/analytics/health")).body).checks.length).toBeGreaterThan(5)
    expect(goalsSchema.parse((await call("GET", "/analytics/goals")).body).year).toBeGreaterThan(2000)
  })

  it("runs every widget query of every dashboard and every result validates", async () => {
    const owner = await login()
    const dashboards = dashboardsSchema.parse((await call("GET", "/dashboards")).body)
    expect(dashboards.length).toBeGreaterThanOrEqual(1)
    for (const d of dashboards) {
      for (const w of d.widgets) {
        if (!w.query) continue
        const res = await call("POST", "/analytics/query", analyticsQuerySchema.parse(w.query), owner)
        expect(res.status, `${d.name} / ${w.title}: ${JSON.stringify(res.body)}`).toBe(200)
        const result = analyticsQueryResultSchema.parse(res.body)
        expect(result.drill.length, `${d.name} / ${w.title} drill`).toBe(result.rows.length)
      }
    }
  })

  it("refuses a visitor exactly the widgets the catalog flags as owner-only (the app does not even ask for those)", async () => {
    const catalog = analyticsCatalogSchema.parse((await call("GET", "/analytics/catalog")).body)
    const dashboards = dashboardsSchema.parse((await call("GET", "/dashboards")).body)
    let refused = 0
    for (const d of dashboards) {
      for (const w of d.widgets) {
        if (!w.query) continue
        const query = analyticsQuerySchema.parse(w.query)
        const expected = ownerOnlyKeysIn(catalog, query).length > 0 ? 403 : 200
        const res = await call("POST", "/analytics/query", query)
        expect(res.status, `${d.name} / ${w.title}: ${JSON.stringify(res.body)}`).toBe(expected)
        if (expected === 403) refused++
      }
    }
    expect(refused).toBeGreaterThan(0)
  })

  it("answers an invalid query with 422 invalid_query and valid keys", async () => {
    const { status, body } = await call("POST", "/analytics/query", { measures: ["bookz"] })
    expect(status).toBe(422)
    expect(JSON.stringify(body)).toContain("invalid_query")
    expect(JSON.stringify(body)).toContain("books")
  })

  it("saves a dashboard (round trip), reads it back and deletes it", async () => {
    const cookie = await login()
    const [overview] = dashboardsSchema.parse((await call("GET", "/dashboards")).body)
    const created = await call("POST", "/dashboards", { ...toDashboardInput(overview), name: "Contract test", is_default: false }, cookie)
    expect(created.status, JSON.stringify(created.body)).toBe(201)
    const saved = dashboardSchema.parse(created.body)
    expect(saved.widgets).toHaveLength(overview.widgets.length)
    const updated = await call("PUT", `/dashboards/${saved.id}`, { ...toDashboardInput(saved), name: "Contract test 2" }, cookie)
    expect(updated.status, JSON.stringify(updated.body)).toBe(200)
    expect((await call("DELETE", `/dashboards/${saved.id}`, undefined, cookie)).status).toBe(204)
  })
})
