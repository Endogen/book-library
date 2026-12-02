/** `/analytics/*` and `/dashboards/*` routes for the mock API (see mock-api.ts, which mounts them). */
import type { Book, BookSummary } from "../../src/lib/api/schemas"
import { analyticsQuerySchema, dashboardInputSchema, emptyGroup, filterGroupSchema } from "../../src/lib/api/schemas/analytics.ts"
import { goals, healthReport, insights, seedDashboards } from "./content.ts"
import { catalog, filterBooks, QueryError, runQuery } from "./engine.ts"

interface Req {
  body: unknown
}
interface Res {
  status: number
  json?: unknown
}
type Handler = (req: Req & { session: { authed: boolean } }, ...groups: string[]) => Res
export type AnalyticsRoute = [method: string, pattern: RegExp, handler: Handler]

export interface AnalyticsDeps {
  books: () => Book[]
  summarize: (b: Book) => BookSummary
  json: (data: unknown, status?: number) => Res
  fail: (status: number, code: string, message: string, details?: unknown) => Res
}

type Dashboard = ReturnType<typeof seedDashboards>[number]

export function createAnalyticsRoutes(deps: AnalyticsDeps) {
  const { json, fail } = deps
  let dashboards: Dashboard[] = seedDashboards()
  let storedGoals = { reading_target: 24 as number | null, buying_target: 12 as number | null }
  const needAuth = (r: { session: { authed: boolean } }) => (r.session.authed ? null : fail(401, "unauthorized", "Sign in to make changes."))

  const invalid = (message: string, details: unknown) => fail(422, "validation_error", message, details)

  const query: Handler = (req) => {
    const parsed = analyticsQuerySchema.safeParse(req.body ?? {})
    if (!parsed.success) return invalid("Invalid analytics query.", { errors: parsed.error.issues.map((i) => ({ loc: i.path, message: i.message, type: i.code })) })
    try {
      return json(runQuery(deps.books(), parsed.data))
    } catch (e) {
      if (e instanceof QueryError) return invalid(e.message, e.details)
      throw e
    }
  }

  const drilldown: Handler = (req) => {
    const body = (req.body ?? {}) as { filter?: unknown; limit?: number; offset?: number }
    const filter = filterGroupSchema.safeParse(body.filter ?? emptyGroup())
    if (!filter.success) return invalid("Invalid filter.", {})
    try {
      const matched = filterBooks(deps.books(), filter.data)
      const [limit, offset] = [Math.min(200, body.limit ?? 50), body.offset ?? 0]
      return json({ items: matched.slice(offset, offset + limit).map(deps.summarize), total: matched.length, limit, offset })
    } catch (e) {
      if (e instanceof QueryError) return invalid(e.message, e.details)
      throw e
    }
  }

  const saveDashboard = (req: Req & { session: { authed: boolean } }, id?: string): Res => {
    const denied = needAuth(req)
    if (denied) return denied
    const parsed = dashboardInputSchema.safeParse(req.body)
    if (!parsed.success) return invalid("Invalid dashboard.", {})
    const dashboard = { ...parsed.data, id: id ?? `d${Date.now()}`, is_default: parsed.data.is_default ?? false, global_filter: parsed.data.global_filter ?? emptyGroup() } as Dashboard
    dashboards = id ? dashboards.map((d) => (d.id === id ? dashboard : d)) : [...dashboards, dashboard]
    return json(dashboard, id ? 200 : 201)
  }

  const routes: AnalyticsRoute[] = [
    ["GET", /^\/analytics\/catalog$/, () => json(catalog())],
    ["POST", /^\/analytics\/query$/, query],
    ["POST", /^\/analytics\/books$/, drilldown],
    ["GET", /^\/analytics\/insights$/, () => json(insights(deps.books()))],
    ["GET", /^\/analytics\/health$/, () => json(healthReport(deps.books()))],
    ["GET", /^\/analytics\/goals$/, () => json(goals(deps.books(), storedGoals))],
    [
      "PUT",
      /^\/analytics\/goals$/,
      (r) => needAuth(r) ?? ((storedGoals = { ...storedGoals, ...(r.body as object) }), json(goals(deps.books(), storedGoals))),
    ],
    ["GET", /^\/dashboards$/, () => json(dashboards)],
    ["POST", /^\/dashboards$/, (r) => saveDashboard(r)],
    ["GET", /^\/dashboards\/([^/]+)$/, (_r, id) => (dashboards.find((d) => d.id === id) ? json(dashboards.find((d) => d.id === id)) : fail(404, "not_found", "No such dashboard."))],
    ["PUT", /^\/dashboards\/([^/]+)$/, (r, id) => saveDashboard(r, id)],
    ["DELETE", /^\/dashboards\/([^/]+)$/, (r, id) => needAuth(r) ?? ((dashboards = dashboards.filter((d) => d.id !== id)), { status: 204 })],
  ]
  return {
    routes,
    reset() {
      dashboards = seedDashboards()
      storedGoals = { reading_target: 24, buying_target: 12 }
    },
  }
}
