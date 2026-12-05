/**
 * Contract check against a REAL backend. Skipped unless BOOKLIB_LIVE_URL is set:
 *
 *   (cd backend && uv run python ../scripts/run_dev.py)           # :8000, 64 seeded books
 *   BOOKLIB_LIVE_URL=http://127.0.0.1:8000 BOOKLIB_LIVE_PASSWORD=codex-dev-password npm test -- live-contract
 *
 * Every response is parsed by the same zod schemas the app uses, and the filter codec's query
 * strings are sent as-is (the backend rejects unknown params with 422).
 */
import { describe, expect, it } from "vitest"
import { buildQuery, type QueryParams } from "./client"
import { emptyFilters, forVisitor, parseFilters, toApiQuery, toSortedFilterQuery } from "@/lib/filters/codec"
import { barcodeLookupSchema, bookCandidateSchema, bookIdsSchema, bookPageSchema, bookSchema, facetsSchema, loanPageSchema, loanSchema, providersSchema, quotePageSchema, quoteSchema, readingSchema, settingsSchema, type BookPatch } from "./schemas"
import { LIVE_BASE as BASE, LIVE_PASSWORD, liveOwnerCookie as ownerCookie } from "./live-support"

async function get(path: string, query: QueryParams = {}, cookie?: string) {
  const qs = buildQuery(query)
  const res = await fetch(`${BASE}/api/v1${path}${qs ? `?${qs}` : ""}`, { headers: cookie ? { cookie } : {} })
  return { status: res.status, body: (await res.json().catch(() => null)) as unknown }
}

describe.skipIf(!BASE)("live backend contract", () => {
  it("lists books and the page validates", async () => {
    const { status, body } = await get("/books", toApiQuery(emptyFilters(), { limit: 60, offset: 0 }))
    expect(status).toBe(200)
    const page = bookPageSchema.parse(body)
    expect(page.items.length).toBeGreaterThan(0)
    expect(page.total).toBeGreaterThanOrEqual(page.items.length)
  })

  it("accepts every filter the codec can emit", async () => {
    const url = "q=war&author=Leo+Tolstoy&tag=classic&category=Fiction&rarity=rare&rarity=common&condition=good&read_status=read&binding=hardcover&language=en&has_file=true&signed=true&first_edition=true&rating_min=2&pages_min=10&pages_max=2000&year_min=1800&year_max=2030&price_min=0&price_max=500&sort=-rating"
    const query = toApiQuery(parseFilters(new URLSearchParams(url)), { limit: 20, offset: 0 })
    const owner = await ownerCookie()
    const { status, body } = await get("/books", query, owner)
    expect(status, JSON.stringify(body)).toBe(200)
    bookPageSchema.parse(body)
    // A visitor is refused exactly the filters and sorts the app takes out of their hands (see `forVisitor`).
    const visitor = await get("/books", toApiQuery(parseFilters(new URLSearchParams(url)), { limit: 20, offset: 0 }))
    expect(visitor.status).toBe(403)
    const stripped = toApiQuery(forVisitor(parseFilters(new URLSearchParams(url))), { limit: 20, offset: 0 })
    expect((await get("/books", stripped)).status).toBe(200)
  })

  it("lists every matching id for the codec's filters, in the list's order", async () => {
    const filters = parseFilters(new URLSearchParams("tag=classic&sort=-rating"))
    const owner = await ownerCookie()
    const { status, body } = await get("/books/ids", toSortedFilterQuery(filters), owner)
    expect(status, JSON.stringify(body)).toBe(200)
    const all = bookIdsSchema.parse(body)
    const page = bookPageSchema.parse((await get("/books", toApiQuery(filters, { limit: 200, offset: 0 }), owner)).body)
    expect(all.ids.slice(0, page.items.length)).toEqual(page.items.map((b) => b.id))
    expect(all.total).toBe(page.total)
  })

  it("returns a full book with files and price history", async () => {
    const list = bookPageSchema.parse((await get("/books", { limit: 1 })).body)
    const { status, body } = await get(`/books/${list.items[0].id}`)
    expect(status).toBe(200)
    const book = bookSchema.parse(body)
    expect(book.title).toBe(list.items[0].title)
  })

  it("serves facets, providers and nested settings", async () => {
    const facets = facetsSchema.parse((await get("/facets")).body)
    expect(facets.tags.length).toBeGreaterThan(0)
    const providers = providersSchema.parse((await get("/providers")).body)
    expect(providers.some((p) => p.is_default || p.enabled)).toBe(true)
    const settings = settingsSchema.parse((await get("/settings")).body)
    expect(["shelf", "library", "list"]).toContain(settings.ui.default_view)
  })

  it("reports auth state and logs in with the dev password", async () => {
    expect((await get("/auth/me")).body).toMatchObject({ authenticated: false })
    const res = await fetch(`${BASE}/api/v1/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: LIVE_PASSWORD }) })
    expect(res.status).toBe(200)
    const cookie = res.headers.get("set-cookie")?.split(";")[0]
    expect(cookie).toContain("codex_session")
    expect((await get("/auth/me", {}, cookie)).body).toMatchObject({ authenticated: true })
  })

  it("validates a barcode lookup, and creates a book from a candidate that has crossed the schema", async () => {
    const owner = await ownerCookie()
    const lookup = await get("/lookup/barcode/9780140449136", { provider: "all" }, owner) // providers may fail offline: the envelope still validates
    expect(lookup.status).toBe(200)
    barcodeLookupSchema.parse(lookup.body)

    const candidate = bookCandidateSchema.parse({ title: "Contract probe", provider: "contract-test", authors: ["Test Author"], categories: ["Probe"], page_count: 12 })
    const post = (body: unknown) => fetch(`${BASE}/api/v1/lookup/candidate/import`, { method: "POST", headers: { "content-type": "application/json", cookie: owner }, body: JSON.stringify(body) })
    // `live_*` is not an editable field: this is why bookInputSchema no longer carries it.
    expect((await post({ candidate, extra: { live_price: 1 } })).status).toBe(422)
    const created = await post({ candidate, extra: { notes: "from the live contract test" } satisfies BookPatch })
    expect(created.status, await created.clone().text()).toBe(201)
    const book = bookSchema.parse(await created.json())
    try {
      expect(book).toMatchObject({ title: "Contract probe", authors: ["Test Author"], page_count: 12, metadata_source: "contract-test" })
    } finally {
      await fetch(`${BASE}/api/v1/books/${book.id}`, { method: "DELETE", headers: { cookie: owner } })
    }
  })

  it("logs a read, a loan and a quote, mirrors them on the book and hides loans and notes from visitors", async () => {
    const owner = await ownerCookie()
    const send = (method: string, path: string, body?: unknown) => fetch(`${BASE}/api/v1${path}`, { method, headers: { "content-type": "application/json", cookie: owner }, body: body === undefined ? undefined : JSON.stringify(body) })
    const created = await send("POST", "/books", { title: "Records probe", page_count: 300 })
    expect(created.status).toBe(201)
    const { id } = bookSchema.parse(await created.json())
    try {
      readingSchema.parse(await (await send("POST", `/books/${id}/readings`, { outcome: "reading", started_on: "2026-01-02", note: "private" })).json())
      expect((await send("PATCH", `/books/${id}`, { current_page: 120 } satisfies BookPatch)).status).toBe(200)
      loanSchema.parse(await (await send("POST", `/books/${id}/loans`, { borrower: "Contract", lent_on: "2026-01-03" })).json())
      quoteSchema.parse(await (await send("POST", `/books/${id}/quotes`, { text: "A probing line.", page: "12", note: "private" })).json())
      const mine = bookSchema.parse((await get(`/books/${id}`, {}, owner)).body)
      expect(mine).toMatchObject({ read_status: "reading", started_date: "2026-01-02", current_page: 120, lent_to: "Contract" })
      const seen = bookSchema.parse((await get(`/books/${id}`)).body)
      expect({ loans: seen.loans, lent_to: seen.lent_to, notes: [...seen.readings, ...seen.quotes].map((r) => r.note) }).toEqual({ loans: [], lent_to: null, notes: [null, null] })
      loanPageSchema.parse((await get("/loans", { open: true }, owner)).body)
      quotePageSchema.parse((await get("/quotes", { q: "probing" })).body)
      expect((await get("/books", { on_loan: true })).status).toBe(403)
    } finally {
      await send("DELETE", `/books/${id}`)
    }
  })

  it("rejects unknown query params with the documented 422 envelope", async () => {
    const { status, body } = await get("/books", { started_from: "2026-01-01" })
    expect(status).toBe(422)
    expect(body).toMatchObject({ error: { code: "validation_error" } })
  })
})
