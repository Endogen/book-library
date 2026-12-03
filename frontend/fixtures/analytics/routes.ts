/** `/analytics/*` and `/dashboards/*` routes for the mock API (see mock-api.ts, which mounts them). */
import type { Book, BookSummary } from "../../src/lib/api/schemas"
import { analyticsQuerySchema, dashboardSchema, emptyGroup, filterGroupSchema, toDashboardInput, type Dashboard } from "../../src/lib/api/schemas/analytics.ts"
import { zAnalyticsQueryInput } from "../../src/lib/api/generated/zod.gen.ts"
import { goals, healthReport, insights, seedDashboards, type StoredGoals } from "./content.ts"
import { catalog, filterBooks, QueryError, resolveRange, runQuery } from "./engine.ts"
import { privateKeysIn } from "./privacy.ts"
import { DIM } from "./semantic.ts"

interface Req {
  body: unknown
  search?: URLSearchParams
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
  /** The same row as a visitor may see it (the owner-only fields left out). */
  redact: (row: BookSummary) => BookSummary
  json: (data: unknown, status?: number) => Res
  fail: (status: number, code: string, message: string, details?: unknown) => Res
  newDashboardId: () => string
}

const DAY = 86_400_000
const dayOf = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : null)
const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10)
const spread = (id: string, mod: number) => [...id].reduce((n, c) => n + c.charCodeAt(0), 0) % mod

/**
 * The fixture books carry no reading or purchase dates, which would leave every time chart empty. Derive stable ones
 * from the date each book was added (read books finished a few weeks later, priced books bought just before).
 */
export function enrichBooks(books: Book[]): Book[] {
  return books.map((b) => {
    const added = dayOf(b.created_at)
    if (!added) return b
    return {
      ...b,
      read_date: b.read_date ?? (b.read_status === "read" ? shift(added, 14 + spread(b.id, 40)) : null),
      buy_date: b.buy_date ?? (b.buy_price ? shift(added, -spread(b.id, 9)) : null),
    }
  })
}

/** "Today" for the mock: just after the newest fixture date, so rolling ranges (last 12 months) show data. MOCK_TODAY overrides. */
export function mockToday(books: Book[]): Date {
  const pinned = globalThis.process?.env?.MOCK_TODAY
  if (pinned) return new Date(`${pinned}T12:00:00Z`)
  const latest = books.flatMap((b) => [dayOf(b.created_at), dayOf(b.read_date), dayOf(b.buy_date)]).reduce<string>((m, d) => (d && d > m ? d : m), "2024-01-01")
  return new Date(`${shift(latest, 30)}T12:00:00Z`)
}

/** The buying goals are the owner's; a visitor gets them as null (reading goals stay public). */
const withoutBuying = <G extends object>(goals: G): G => ({ ...goals, buying_target: null, buying_budget: null, buying_count: null, buying_spend: null })

const DEFAULT_GOALS: StoredGoals = { reading_target: 12, buying_target: 10, buying_budget: 400 }

export function createAnalyticsRoutes(deps: AnalyticsDeps) {
  const { json, fail } = deps
  let dashboards: Dashboard[] = seedDashboards()
  let storedGoals: StoredGoals = { ...DEFAULT_GOALS }
  const needAuth = (r: { session: { authed: boolean } }) => (r.session.authed ? null : fail(401, "unauthorized", "Sign in to make changes."))
  const invalid = (message: string, details: unknown) => fail(422, "invalid_query", message, details)
  const ownerOnly = (keys: string[]): Res => fail(403, "owner_only", "Log in to use the owner's private details (what was paid, where books are kept, who has them).", { fields: keys })
  /** A visitor's query that reaches into private data is refused before it runs, like the backend does. */
  const refuseVisitor = (r: { session: { authed: boolean } }, query: Parameters<typeof privateKeysIn>[0]): Res | null => {
    const keys = r.session.authed ? [] : privateKeysIn(query)
    return keys.length ? ownerOnly(keys) : null
  }
  const queryFailure = (e: unknown): Res => {
    if (e instanceof QueryError) return invalid(e.message, e.details)
    throw e
  }

  const query: Handler = (req) => {
    const malformed = zAnalyticsQueryInput.safeParse(req.body ?? {})
    if (!malformed.success) return fail(422, "validation_error", "Request validation failed", { errors: malformed.error.issues.map((i) => ({ loc: ["body", ...i.path], message: i.message, type: i.code })) })
    const parsed = analyticsQuerySchema.safeParse(req.body ?? {})
    if (!parsed.success) return invalid("Invalid analytics query.", { errors: parsed.error.issues.map((i) => ({ loc: i.path, message: i.message, type: i.code })) })
    const refused = refuseVisitor(req, parsed.data)
    if (refused) return refused
    try {
      const books = enrichBooks(deps.books())
      return json(runQuery(books, parsed.data, mockToday(books)))
    } catch (e) {
      return queryFailure(e)
    }
  }

  const drilldown: Handler = (req) => {
    const body = (req.body ?? {}) as { filter?: unknown; limit?: number; offset?: number; date_range?: never; date_field?: string; sort?: string }
    const filter = filterGroupSchema.safeParse(body.filter ?? emptyGroup())
    if (!filter.success) return invalid("Invalid filter.", {})
    const refused = refuseVisitor(req, { filter: filter.data, date_field: body.date_field })
    if (refused) return refused
    try {
      const books = enrichBooks(deps.books())
      let matched = filterBooks(books, filter.data)
      const window = resolveRange(body.date_range, mockToday(books).toISOString().slice(0, 10))
      const field = body.date_field ?? "added_at"
      if (window) matched = matched.filter((b) => { const v = DIM.get(field)?.raw(b)[0]; return typeof v === "string" && v >= window.from && v <= window.to })
      const [limit, offset] = [Math.min(200, body.limit ?? 50), body.offset ?? 0]
      return json({ items: matched.slice(offset, offset + limit).map((b) => (req.session.authed ? deps.summarize(b) : deps.redact(deps.summarize(b)))), total: matched.length, limit, offset })
    } catch (e) {
      return queryFailure(e)
    }
  }

  const toNext = (data: Parameters<typeof toDashboardInput>[0], previous: Dashboard | undefined, id?: string): Dashboard => {
    const keepDefault = Boolean(previous?.is_default)
    const body = toDashboardInput({ ...data, is_default: data.is_default || keepDefault })
    const identity = { id: id ?? deps.newDashboardId(), slug: previous?.slug ?? null, builtin: previous?.builtin ?? false, position: previous?.position ?? dashboards.length }
    return { ...previous, ...body, ...identity } as Dashboard
  }

  const saveDashboard = (req: Req & { session: { authed: boolean } }, id?: string): Res => {
    const denied = needAuth(req)
    if (denied) return denied
    const parsed = dashboardSchema.omit({ id: true }).safeParse({ ...((req.body ?? {}) as object), builtin: false })
    if (!parsed.success) return invalid("Invalid dashboard.", { errors: parsed.error.issues.map((i) => ({ loc: i.path, message: i.message, type: i.code })) })
    const previous = dashboards.find((d) => d.id === id)
    if (id && !previous) return fail(404, "dashboard_not_found", "Dashboard not found")
    const next = toNext(parsed.data, previous, id)
    const demote = (d: Dashboard) => (next.is_default && d.id !== next.id ? { ...d, is_default: false } : d)
    dashboards = id ? dashboards.map((d) => (d.id === id ? next : demote(d))) : [...dashboards.map(demote), next]
    return json(next, id ? 200 : 201)
  }

  const reorder: Handler = (req) => {
    const ids = ((req.body ?? {}) as { ids?: string[] }).ids ?? []
    const listed = ids.flatMap((id) => dashboards.find((d) => d.id === id) ?? [])
    const rest = dashboards.filter((d) => !ids.includes(d.id))
    dashboards = [...listed, ...rest].map((d, position) => ({ ...d, position }))
    return json(dashboards)
  }

  const remove: Handler = (_r, id) => {
    const gone = dashboards.find((d) => d.id === id)
    if (!gone) return fail(404, "dashboard_not_found", "Dashboard not found")
    dashboards = dashboards.filter((d) => d.id !== id)
    if (gone.is_default && dashboards[0]) dashboards = dashboards.map((d, i) => ({ ...d, is_default: i === 0 }))
    return { status: 204 }
  }

  const restore: Handler = () => {
    const have = new Set(dashboards.map((d) => d.slug))
    const missing = seedDashboards().filter((d) => !have.has(d.slug ?? ""))
    dashboards = [...dashboards, ...missing].map((d, position) => ({ ...d, position }))
    return json(missing)
  }

  const find = (id: string) => dashboards.find((d) => d.id === id)
  const guarded = (fn: Handler): Handler => (r, ...g) => needAuth(r) ?? fn(r, ...g)
  const data = () => enrichBooks(deps.books())
  const goalsNow = () => mockToday(data())
  const goalsBody = () => goals(data(), storedGoals, goalsNow())

  const routes: AnalyticsRoute[] = [
    ["GET", /^\/analytics\/catalog$/, () => json(catalog())],
    ["POST", /^\/analytics\/query$/, query],
    ["POST", /^\/analytics\/books$/, drilldown],
    ["GET", /^\/analytics\/insights$/, (r) => json(insights(data(), Number(r.search?.get("limit") ?? 12)))],
    ["GET", /^\/analytics\/health$/, () => json(healthReport(data()))],
    ["GET", /^\/analytics\/goals$/, (r) => json(r.session.authed ? goalsBody() : withoutBuying(goalsBody()))],
    ["PUT", /^\/analytics\/goals$/, guarded((r) => ((storedGoals = { ...storedGoals, ...(r.body as Partial<StoredGoals>) }), json(goalsBody())))],
    ["GET", /^\/dashboards$/, () => json(dashboards)],
    ["POST", /^\/dashboards$/, (r) => saveDashboard(r)],
    ["PUT", /^\/dashboards\/order$/, guarded(reorder)],
    ["POST", /^\/dashboards\/restore-defaults$/, guarded(restore)],
    ["GET", /^\/dashboards\/([^/]+)$/, (_r, id) => (find(id) ? json(find(id)) : fail(404, "dashboard_not_found", "Dashboard not found"))],
    ["PUT", /^\/dashboards\/([^/]+)$/, (r, id) => saveDashboard(r, id)],
    ["DELETE", /^\/dashboards\/([^/]+)$/, guarded(remove)],
  ]
  return {
    routes,
    reset() {
      dashboards = seedDashboards()
      storedGoals = { ...DEFAULT_GOALS }
    },
  }
}
