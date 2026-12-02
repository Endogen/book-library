/**
 * Framework-free implementation of the /api/v1 contract over the fixture books.
 * Shared by the standalone mock server (`npm run mock`) and Playwright's network
 * mocking (`e2e/support/mock-api.ts`), so UI work never needs the real backend.
 */
import type { Book, BookSummary } from "../src/lib/api/schemas"
import { decodeDataUrl } from "./covers.ts"
import { createAnalyticsRoutes } from "./analytics/routes.ts"
import { FIXTURE_BOOKS, toApiBook, type FixtureBook } from "./books.ts"

export interface Session {
  authed: boolean
}

export interface MockRequest {
  method: string
  /** Full pathname, e.g. /api/v1/books */
  pathname: string
  search: URLSearchParams
  body: unknown
  session: Session
}

export interface MockResponse {
  status: number
  json?: unknown
  body?: Uint8Array
  headers?: Record<string, string>
}

export interface MockApiOptions {
  password?: string
  setupRequired?: boolean
  books?: FixtureBook[]
}

const PREFIX = "/api/v1"

/** Partial merge, like the backend: `ui` merges key by key. */
function mergeSettings<T extends { ui: object }>(current: T, patch: unknown): T {
  const p = (patch ?? {}) as { ui?: object }
  return { ...current, ...p, ui: { ...current.ui, ...p.ui } }
}
const json = (data: unknown, status = 200, headers?: Record<string, string>): MockResponse => ({ status, json: data, headers })
const fail = (status: number, code: string, message: string, details?: unknown): MockResponse => json({ error: { code, message, ...(details ? { details } : {}) } }, status)

const SUMMARY_KEYS = [
  "id", "title", "subtitle", "authors", "barcode", "cover_image_id", "spine_color", "spine_image_id", "dimensions",
  "page_count", "rating", "rarity", "tags", "categories", "read_status", "has_file", "published_date", "binding",
] as const

function summarize(book: Book): BookSummary {
  return Object.fromEntries(SUMMARY_KEYS.map((k) => [k, book[k]])) as unknown as BookSummary
}

/* ----------------------------------------------------------------- filtering */

type Pred = (b: Book) => boolean

const hasAny = (values: string[], wanted: string[]) => wanted.length === 0 || values.some((v) => wanted.includes(v))
const year = (b: Book) => Number((b.published_date ?? "").slice(0, 4)) || 0

function textMatch(b: Book, q: string): boolean {
  const hay = [b.title, b.subtitle, ...b.authors, ...b.tags, ...b.categories, b.summary].join(" ").toLowerCase()
  return q.toLowerCase().split(/\s+/).every((word) => hay.includes(word))
}

function predicates(sp: URLSearchParams): Pred[] {
  const all = (k: string) => sp.getAll(k)
  const num = (k: string) => (sp.has(k) ? Number(sp.get(k)) : null)
  const preds: Pred[] = []
  const q = sp.get("q")?.trim()
  if (q) preds.push((b) => textMatch(b, q))
  preds.push((b) => hasAny(b.authors, all("author")))
  preds.push((b) => hasAny(b.tags, all("tag")))
  preds.push((b) => hasAny(b.categories, all("category")))
  for (const k of ["rarity", "condition", "read_status", "binding", "language"] as const) {
    preds.push((b) => all(k).length === 0 || all(k).includes(String(b[k])))
  }
  if (sp.get("has_file") === "true") preds.push((b) => b.has_file)
  if (sp.get("signed") === "true") preds.push((b) => b.is_signed)
  if (sp.get("first_edition") === "true") preds.push((b) => b.is_first_edition)
  const bounds: [string, (b: Book, v: number) => boolean][] = [
    ["rating_min", (b, v) => (b.rating ?? 0) >= v],
    ["pages_min", (b, v) => (b.page_count ?? 0) >= v],
    ["pages_max", (b, v) => (b.page_count ?? 0) <= v],
    ["year_min", (b, v) => year(b) >= v],
    ["year_max", (b, v) => year(b) <= v],
    ["price_min", (b, v) => (b.live_price ?? b.buy_price ?? 0) >= v],
    ["price_max", (b, v) => (b.live_price ?? b.buy_price ?? 0) <= v],
  ]
  for (const [key, test] of bounds) {
    const v = num(key)
    if (v !== null) preds.push((b) => test(b, v))
  }
  return preds
}

const RARITY_RANK = { common: 0, uncommon: 1, rare: 2, very_rare: 3, legendary: 4 } as const

const SORTERS: Record<string, (b: Book) => string | number> = {
  title: (b) => b.title.toLowerCase(),
  author: (b) => (b.authors[0] ?? "").toLowerCase(),
  added: (b) => b.created_at ?? "",
  published: (b) => b.published_date ?? "",
  rating: (b) => b.rating ?? -1,
  pages: (b) => b.page_count ?? 0,
  price: (b) => b.live_price ?? b.buy_price ?? 0,
  rarity: (b) => (b.rarity ? RARITY_RANK[b.rarity] : -1),
}

function sortBooks(books: Book[], sort: string): Book[] {
  const desc = sort.startsWith("-")
  const key = SORTERS[sort.replace(/^-/, "")] ?? SORTERS.title
  const dir = desc ? -1 : 1
  return [...books].sort((a, b) => {
    const [x, y] = [key(a), key(b)]
    return (x < y ? -1 : x > y ? 1 : 0) * dir
  })
}

function facetCounts(values: string[][]) {
  const counts = new Map<string, number>()
  for (const v of values.flat()) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
}

/* ------------------------------------------------------------------- factory */

export function createMockApi(options: MockApiOptions = {}) {
  const password = options.password ?? "codex"
  let setupRequired = options.setupRequired ?? false
  let books: FixtureBook[] = (options.books ?? FIXTURE_BOOKS).map((b) => ({ ...b }))
  const providers = [
    { key: "openlibrary", name: "Open Library", enabled: true, is_default: true, priority: 1, configured: true, capabilities: ["metadata", "cover", "search_by_text"], config_schema: [], has_secrets: {} },
    { key: "googlebooks", name: "Google Books", enabled: true, is_default: false, priority: 2, configured: true, capabilities: ["metadata", "cover", "price"], config_schema: [{ field: "api_key", label: "API key", secret: true, required: false }], has_secrets: { api_key: false } },
    { key: "isbndb", name: "ISBNdb", enabled: false, is_default: false, priority: 3, configured: false, capabilities: ["metadata", "price"], config_schema: [{ field: "api_key", label: "API key", secret: true, required: true }], has_secrets: { api_key: false } },
  ]
  let settings = { ui: { columns: ["cover", "title", "authors", "published_date", "page_count", "rating", "read_status", "tags"], default_view: "library" }, currency: "EUR", locale: "en" }
  let tokens = [{ id: "t1", name: "Claude desktop", created_at: "2024-05-01T10:00:00Z", last_used_at: null, revoked_at: null }]

  const needAuth = (req: MockRequest) => (req.session.authed ? null : fail(401, "unauthorized", "Sign in to make changes."))
  const find = (id: string) => books.find((b) => b.id === id)
  const notFound = () => fail(404, "book_not_found", "No such book in your collection.")

  const listBooks = (req: MockRequest): MockResponse => {
    const preds = predicates(req.search)
    const matched = sortBooks(books.filter((b) => preds.every((p) => p(b))), req.search.get("sort") ?? "-added")
    const limit = Math.min(200, Number(req.search.get("limit") ?? 60))
    const offset = Number(req.search.get("offset") ?? 0)
    return json({ items: matched.slice(offset, offset + limit).map(summarize), total: matched.length, limit, offset })
  }

  const createBook = (req: MockRequest): MockResponse => {
    const denied = needAuth(req)
    if (denied) return denied
    const input = (req.body ?? {}) as Partial<Book>
    if (!input.title) return fail(422, "validation_error", "title: Field required")
    const base = FIXTURE_BOOKS[0]
    const book: FixtureBook = { ...base, ...input, id: `b${Date.now()}`, title: input.title, authors: input.authors ?? [], cover_image_id: null, coverDataUrl: null, files: [], price_history: [], has_file: false }
    books = [book, ...books]
    return json(toApiBook(book), 201)
  }

  const patchBook = (req: MockRequest, id: string): MockResponse => {
    const denied = needAuth(req)
    if (denied) return denied
    const book = find(id)
    if (!book) return notFound()
    Object.assign(book, req.body as object, { updated_at: new Date().toISOString() })
    return json(toApiBook(book))
  }

  const deleteBook = (req: MockRequest, id: string): MockResponse => {
    const denied = needAuth(req)
    if (denied) return denied
    if (!find(id)) return notFound()
    books = books.filter((b) => b.id !== id)
    return { status: 204 }
  }

  const image = (id: string): MockResponse => {
    const owner = books.find((b) => b.cover_image_id === id) ?? FIXTURE_BOOKS.find((b) => b.cover_image_id === id)
    if (!owner?.coverDataUrl) return fail(404, "image_not_found", "No such image.")
    const { mime, bytes } = decodeDataUrl(owner.coverDataUrl)
    return { status: 200, body: bytes, headers: { "content-type": mime, "cache-control": "public, max-age=31536000, immutable" } }
  }

  const lookupBarcode = (code: string): MockResponse => {
    const hit = FIXTURE_BOOKS.find((b) => b.barcode === code)
    const candidate = hit && { ...pick(toApiBook(hit)), cover_url: null, provider: "openlibrary", provider_url: `https://openlibrary.org/isbn/${code}`, confidence: 0.96 }
    return json({
      code,
      normalised_code: code.replace(/\D/g, ""),
      results: [{ provider: "openlibrary", ok: !!candidate, error: candidate ? null : "No match", candidate: candidate ?? null }],
      default_provider: "openlibrary",
      duplicate_book_id: books.find((b) => b.barcode === code)?.id ?? null,
    })
  }

  const login = (req: MockRequest): MockResponse => {
    const given = (req.body as { password?: string } | null)?.password
    if (given !== password) return fail(401, "invalid_credentials", "That password is not right.")
    req.session.authed = true
    return json({ authenticated: true }, 200, { "set-cookie": "codex_session=mock; Path=/; HttpOnly; SameSite=Lax" })
  }

  const setup = (req: MockRequest): MockResponse => {
    if (!setupRequired) return fail(409, "already_configured", "A password already exists.")
    setupRequired = false
    req.session.authed = true
    return json({ authenticated: true }, 200, { "set-cookie": "codex_session=mock; Path=/; HttpOnly; SameSite=Lax" })
  }

  const analytics = createAnalyticsRoutes({ books: () => books, summarize, json, fail })

  type Route = [method: string, pattern: RegExp, handler: (req: MockRequest, ...groups: string[]) => MockResponse]
  const routes: Route[] = [
    ["GET", /^\/health$/, () => json({ status: "ok", db: "ok" })],
    ["GET", /^\/auth\/me$/, (r) => json({ authenticated: r.session.authed, setup_required: setupRequired })],
    ["POST", /^\/auth\/login$/, login],
    ["POST", /^\/auth\/setup$/, setup],
    ["POST", /^\/auth\/logout$/, (r) => ((r.session.authed = false), { status: 204, headers: { "set-cookie": "codex_session=; Path=/; Max-Age=0" } })],
    ["GET", /^\/books$/, listBooks],
    ["POST", /^\/books$/, createBook],
    ["GET", /^\/books\/by-barcode\/([^/]+)$/, (_r, code) => (books.find((b) => b.barcode === code) ? json(toApiBook(books.find((b) => b.barcode === code) as FixtureBook)) : fail(404, "book_not_found", "Not in your collection."))],
    ["GET", /^\/books\/([^/]+)$/, (_r, id) => (find(id) ? json(toApiBook(find(id) as FixtureBook)) : notFound())],
    ["PATCH", /^\/books\/([^/]+)$/, patchBook],
    ["DELETE", /^\/books\/([^/]+)$/, deleteBook],
    ["GET", /^\/facets$/, () => json({
      tags: facetCounts(books.map((b) => b.tags)),
      categories: facetCounts(books.map((b) => b.categories)),
      authors: facetCounts(books.map((b) => b.authors)),
      languages: facetCounts(books.map((b) => (b.language ? [b.language] : []))),
      publishers: facetCounts(books.map((b) => (b.publisher ? [b.publisher] : []))),
    })],
    ["GET", /^\/images\/([^/]+)$/, (_r, id) => image(id)],
    ["GET", /^\/providers$/, () => json(providers)],
    ["PUT", /^\/providers\/([^/]+)$/, (r, key) => (needAuth(r) ?? ((Object.assign(providers.find((p) => p.key === key) ?? {}, r.body)), { status: 204 }))],
    ["POST", /^\/providers\/([^/]+)\/test$/, (r) => needAuth(r) ?? json({ ok: true, message: "Connection works." })],
    ["GET", /^\/lookup\/barcode\/([^/]+)$/, (_r, code) => lookupBarcode(code)],
    ["GET", /^\/settings$/, () => json(settings)],
    ["PUT", /^\/settings$/, (r) => needAuth(r) ?? json((settings = mergeSettings(settings, r.body)))],
    ["GET", /^\/tokens$/, (r) => needAuth(r) ?? json(tokens)],
    ["POST", /^\/tokens$/, (r) => needAuth(r) ?? ((tokens = [...tokens, { id: `t${tokens.length + 1}`, name: String((r.body as { name?: string })?.name ?? "token"), created_at: new Date().toISOString(), last_used_at: null, revoked_at: null }]), json({ ...tokens[tokens.length - 1], token: "cdx_mock_plaintext_shown_once" }, 201))],
    ["DELETE", /^\/tokens\/([^/]+)$/, (r, id) => needAuth(r) ?? ((tokens = tokens.filter((t) => t.id !== id)), { status: 204 })],
    ...(analytics.routes as Route[]),
  ]

  function pick(book: Book) {
    const keys = ["title", "subtitle", "authors", "barcode", "isbn10", "publisher", "published_date", "language", "page_count", "summary", "series_name", "series_index", "edition", "binding", "categories", "tags", "live_price", "live_currency"] as const
    return Object.fromEntries(keys.map((k) => [k, book[k]]))
  }

  return {
    handle(req: MockRequest): MockResponse {
      const path = req.pathname.startsWith(PREFIX) ? req.pathname.slice(PREFIX.length) : req.pathname
      for (const [method, pattern, handler] of routes) {
        const match = pattern.exec(path)
        if (match && method === req.method) return handler(req, ...match.slice(1).map(decodeURIComponent))
      }
      return fail(404, "not_found", `No mock for ${req.method} ${path}`)
    },
    reset() {
      books = (options.books ?? FIXTURE_BOOKS).map((b) => ({ ...b }))
      analytics.reset()
    },
    get books() {
      return books
    },
  }
}

export type MockApi = ReturnType<typeof createMockApi>
