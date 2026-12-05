import { describe, expect, it } from "vitest"
import { createMockApi, type MockRequest } from "./mock-api.ts"

const PRIVATE = ["buy_price", "buy_date", "bought_at", "notes", "lent_to", "location"] as const

function call(api: ReturnType<typeof createMockApi>, authed: boolean, path: string, query = "", method = "GET", body: unknown = null) {
  const req: MockRequest = { method, pathname: `/api/v1${path}`, search: new URLSearchParams(query), body, session: { authed } }
  return api.handle(req)
}

describe("the mock API serves the owner's currency and locale as public settings", () => {
  it("defaults to euros in English and takes another currency and locale from the options", () => {
    expect(call(createMockApi(), false, "/settings").json).toMatchObject({ currency: "EUR", locale: "en" })
    const api = createMockApi({ settings: { currency: "USD", locale: "en-US" } })
    expect(call(api, false, "/settings").json).toMatchObject({ currency: "USD", locale: "en-US" })
  })
})

describe("the mock API keeps the owner's private data from visitors, like the backend", () => {
  const api = createMockApi({ readSample: () => new Uint8Array([1]) })

  it("shows the owner everything", () => {
    const book = call(api, true, "/books/b01").json as Record<string, unknown>
    expect(book.buy_price).toBe(14.9)
    expect((book.files as unknown[]).length).toBe(1)
    expect(book.has_file).toBe(true)
  })

  it("nulls the private fields and the files of a book detail for a visitor, but keeps the public facts", () => {
    const book = call(api, false, "/books/b01").json as Record<string, unknown>
    for (const field of PRIVATE) expect(book[field], field).toBeNull()
    expect(book.files).toEqual([])
    expect(book.has_file).toBe(false)
    expect(book.condition).not.toBeNull()
    expect(book.live_price).toBe(21.5)
    expect((book.price_history as unknown[]).length).toBeGreaterThan(0)
  })

  it("redacts list rows and by-barcode lookups for a visitor", () => {
    const items = (call(api, false, "/books").json as { items: Record<string, unknown>[] }).items
    expect(items.length).toBeGreaterThan(0)
    for (const item of items) {
      for (const field of PRIVATE) if (field in item) expect(item[field], field).toBeNull()
      expect(item.has_file).toBe(false)
    }
    const barcode = api.books[0].barcode as string
    const byCode = call(api, false, `/books/by-barcode/${barcode}`).json as Record<string, unknown>
    expect(byCode.buy_price).toBeNull()
  })

  it.each([["has_file=true"], ["has_file=false"], ["price_min=1"], ["price_max=100"], ["sort=price"], ["sort=-price"]])("refuses a visitor who filters or sorts by %s, but not the owner", (query) => {
    const refused = call(api, false, "/books", query)
    expect(refused.status).toBe(403)
    expect((refused.json as { error: { code: string } }).error.code).toBe("owner_only")
    expect(call(api, true, "/books", query).status).toBe(200)
  })

  it("serves files to the owner only", () => {
    expect(call(api, false, "/files/f01").status).toBe(401)
    expect(call(api, false, "/files/f01/text").status).toBe(401)
    expect(call(api, true, "/files/f01").status).not.toBe(401)
  })
})

describe("the mock analytics keep the owner's private data from visitors too", () => {
  const api = createMockApi()
  const run = (authed: boolean, body: unknown) => call(api, authed, "/analytics/query", "", "POST", body)

  it("flags what is private in the catalog", () => {
    const catalog = call(api, false, "/analytics/catalog").json as { measures: { key: string; owner_only: boolean }[]; dimensions: { key: string; owner_only: boolean }[]; fields: { key: string; owner_only: boolean }[] }
    const flagged = (list: { key: string; owner_only: boolean }[]) => list.filter((e) => e.owner_only).map((e) => e.key).sort()
    expect(flagged(catalog.measures)).toEqual(["avg_price", "books_with_files", "files", "spent", "value_delta", "value_delta_pct"])
    expect(flagged(catalog.dimensions)).toEqual(["bought_at", "has_file", "location", "on_loan", "price", "shop"])
    expect(flagged(catalog.fields)).toEqual(["lent_to"]) // the catalog lists only the filter-only fields here; the others are dimensions
  })

  it.each([
    ["a private measure", { measures: ["spent"] }],
    ["a private dimension", { measures: ["books"], dimensions: ["location"] }],
    ["a filter on a private field", { measures: ["books"], filter: { op: "and", children: [{ field: "lent_to", op: "not_null" }] } }],
  ])("refuses a visitor %s with 403 owner_only, but not the owner", (_name, body) => {
    const refused = run(false, body)
    expect(refused.status).toBe(403)
    expect((refused.json as { error: { code: string } }).error.code).toBe("owner_only")
    expect(run(true, body).status).toBe(200)
  })

  it("answers a visitor's public question", () => {
    expect(run(false, { measures: ["books"], dimensions: ["author"] }).status).toBe(200)
  })

  it("redacts the rows of a visitor's drill-down and refuses a private filter there", () => {
    const rows = call(api, false, "/analytics/books", "", "POST", { filter: { op: "and", children: [] }, limit: 5 }).json as { items: Record<string, unknown>[] }
    expect(rows.items.length).toBeGreaterThan(0)
    for (const item of rows.items) expect(item.buy_price).toBeNull()
    const refused = call(api, false, "/analytics/books", "", "POST", { filter: { op: "and", children: [{ field: "location", op: "not_null" }] } })
    expect(refused.status).toBe(403)
  })

  it("leaves the buying goals out for a visitor", () => {
    const goals = call(api, false, "/analytics/goals").json as { buying_count: unknown; buying_spend: unknown; buying_target: unknown; buying_budget: unknown }
    expect([goals.buying_count, goals.buying_spend, goals.buying_target, goals.buying_budget]).toEqual([null, null, null, null])
    expect((call(api, true, "/analytics/goals").json as { buying_count: unknown }).buying_count).not.toBeNull()
  })
})
