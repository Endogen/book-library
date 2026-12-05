import { describe, expect, it } from "vitest"
import { createMockApi } from "./mock-api"
import { WISH_CODES } from "./wishlist"

const owner = { authed: true }
const call = (api: ReturnType<typeof createMockApi>, method: string, path: string, body: unknown = null, session = owner, search = "") =>
  api.handle({ method, pathname: `/api/v1${path}`, search: new URLSearchParams(search), body, session })

type Page = { items: { id: string; title: string; priority: string; owned_book_id: string | null }[]; total: number }

describe("mock wishlist routes (mirror backend/src/booklib/api/wishlist.py)", () => {
  it("are the owner's only", () => {
    const api = createMockApi()
    expect(call(api, "GET", "/wishlist", null, { authed: false }).status).toBe(401)
    expect(call(api, "POST", "/wishlist", { title: "x" }, { authed: false }).status).toBe(401)
  })

  it("list most wanted first and mark what the collection has meanwhile", () => {
    const page = call(createMockApi(), "GET", "/wishlist").json as Page
    expect(page.items.map((i) => i.priority)).toEqual(["high", "high", "medium", "medium", "low", "low"])
    expect(page.items.find((i) => i.title === "The Left Hand of Darkness")?.owned_book_id).toBeTruthy()
  })

  it("refuse an owned or already wished barcode, like the backend", () => {
    const api = createMockApi()
    const owned = call(api, "POST", "/wishlist", { title: "Dune", barcode: "9780441013593" })
    expect(owned.status).toBe(409)
    expect((owned.json as { error: { code: string } }).error.code).toBe("already_owned")
    const wished = call(api, "POST", "/wishlist", { title: "Solaris", barcode: WISH_CODES.solaris })
    expect((wished.json as { error: { code: string } }).error.code).toBe("already_wished")
    expect(call(api, "POST", "/wishlist", { title: "x", bogus: 1 }).status).toBe(422)
  })

  it("move a bought wish into the collection, with its details and today's price", () => {
    const api = createMockApi()
    const res = call(api, "POST", "/wishlist/w-gormenghast/acquire", { buy_price: 18.5, buy_currency: "EUR", buy_date: "2026-12-05" })
    expect(res.status).toBe(201)
    const book = res.json as { id: string; title: string; barcode: string; buy_price: number; live_price: number }
    expect(book).toMatchObject({ title: "The Gormenghast Novels", barcode: WISH_CODES.gormenghast, buy_price: 18.5, live_price: 18.5 })
    expect((call(api, "GET", "/wishlist").json as Page).items.some((i) => i.id === "w-gormenghast")).toBe(false)
    expect(call(api, "GET", `/books/${book.id}`).status).toBe(200)
  })

  it("find owned and wished copies by barcode or by title and first author", () => {
    const api = createMockApi()
    const byCode = call(api, "GET", "/wishlist/matches", null, owner, "barcode=9780441013593").json as { owned: { match: string }[] }
    expect(byCode.owned.map((m) => m.match)).toEqual(["barcode"])
    const byTitle = call(api, "GET", "/wishlist/matches", null, owner, "title=MIDDLEMARCH&author=george eliot").json as { wished: { id: string }[] }
    expect(byTitle.wished.map((m) => m.id)).toEqual(["w-middlemarch"])
  })
})
