import { describe, expect, it } from "vitest"
import { wishItemSchema, type WishItem } from "@/lib/api/schemas"
import { bestPrice, filterWishes, parseAuthors, parsePrice, priceVerdict, purchaseDraft, sortWishes, summarize, termsFields, termsOf, todayIso } from "./model"

const wish = (fields: Partial<WishItem> & { title: string }): WishItem => wishItemSchema.parse({ id: fields.title, created_at: "2026-11-01T00:00:00Z", ...fields })

describe("bestPrice", () => {
  it("prefers today's quote, then the list price, else nothing", () => {
    expect(bestPrice(wish({ title: "a", live_price: 9, live_currency: "EUR", list_price: 12, list_currency: "EUR" }))).toEqual({ amount: 9, currency: "EUR", kind: "live" })
    expect(bestPrice(wish({ title: "b", list_price: 12, list_currency: "USD" }))).toEqual({ amount: 12, currency: "USD", kind: "list" })
    expect(bestPrice(wish({ title: "c" }))).toBeNull()
  })
})

describe("priceVerdict", () => {
  it("is at target when the price is at or under the owner's price", () => {
    expect(priceVerdict(wish({ title: "a", live_price: 20, live_currency: "EUR", target_price: 20, target_currency: "EUR" }))).toEqual({ kind: "at_target" })
  })
  it("says by how much a price is over", () => {
    expect(priceVerdict(wish({ title: "a", live_price: 12.99, live_currency: "EUR", target_price: 9, target_currency: "EUR" }))).toEqual({ kind: "over_target", over: 3.99 })
  })
  it("never compares across currencies", () => {
    expect(priceVerdict(wish({ title: "a", list_price: 16, list_currency: "USD", target_price: 20, target_currency: "EUR" }))).toEqual({ kind: "priced" })
  })
  it("knows sold out and unpriced", () => {
    expect(priceVerdict(wish({ title: "a", live_availability: "out_of_stock" }))).toEqual({ kind: "sold_out" })
    expect(priceVerdict(wish({ title: "a" }))).toEqual({ kind: "unpriced" })
    expect(priceVerdict(wish({ title: "a", list_price: 5 }))).toEqual({ kind: "priced" })
  })
})

describe("sortWishes", () => {
  const items = [
    wish({ title: "Low old", priority: "low", created_at: "2026-01-01T00:00:00Z", list_price: 3 }),
    wish({ title: "high new", priority: "high", created_at: "2026-03-01T00:00:00Z" }),
    wish({ title: "Medium", priority: "medium", created_at: "2026-02-01T00:00:00Z", live_price: 8 }),
    wish({ title: "High old", priority: "high", created_at: "2026-01-15T00:00:00Z", list_price: 20 }),
  ]
  const titles = (sorted: WishItem[]) => sorted.map((i) => i.title)
  it("puts the most wanted first, newest first within a priority", () => {
    expect(titles(sortWishes(items, "priority"))).toEqual(["high new", "High old", "Medium", "Low old"])
  })
  it("sorts by date added, title (ignoring case) and price (unpriced last)", () => {
    expect(titles(sortWishes(items, "added"))).toEqual(["high new", "Medium", "High old", "Low old"])
    expect(titles(sortWishes(items, "title"))).toEqual(["high new", "High old", "Low old", "Medium"])
    expect(titles(sortWishes(items, "price"))).toEqual(["Low old", "Medium", "High old", "high new"])
  })
})

describe("filterWishes", () => {
  const items = [
    wish({ title: "Solaris", authors: ["Stanisław Lem"], priority: "medium" }),
    wish({ title: "Middlemarch", authors: ["George Eliot"], notes: "Ask at the Saturday market", priority: "high" }),
  ]
  it("matches every word in title, authors and notes, ignoring accents and case", () => {
    expect(filterWishes(items, { priority: null, q: "stanislaw" }).map((i) => i.title)).toEqual(["Solaris"])
    expect(filterWishes(items, { priority: null, q: "saturday ELIOT" }).map((i) => i.title)).toEqual(["Middlemarch"])
    expect(filterWishes(items, { priority: null, q: "saturday solaris" })).toEqual([])
  })
  it("filters by priority", () => {
    expect(filterWishes(items, { priority: "high", q: "" }).map((i) => i.title)).toEqual(["Middlemarch"])
  })
})

describe("summarize", () => {
  it("counts, sums per currency without converting, and counts bargains and owned ones", () => {
    const summary = summarize([
      wish({ title: "a", priority: "high", live_price: 18.5, live_currency: "EUR", target_price: 20, target_currency: "EUR" }),
      wish({ title: "b", priority: "high", live_price: 12.99, live_currency: "EUR" }),
      wish({ title: "c", list_price: 16, list_currency: "USD" }),
      wish({ title: "d", priority: "low", owned_book_id: "b1" }),
    ])
    expect(summary.count).toBe(4)
    expect(summary.byPriority).toEqual({ high: 2, medium: 1, low: 1 })
    expect(summary.totals).toEqual([
      { currency: "EUR", amount: 31.49 },
      { currency: "USD", amount: 16 },
    ])
    expect(summary.priced).toBe(3)
    expect(summary.atTarget).toBe(1)
    expect(summary.owned).toBe(1)
  })
})

describe("purchase draft and typed values", () => {
  it("starts from today's price in its currency, else the site currency", () => {
    expect(purchaseDraft(wish({ title: "a", live_price: 18.5, live_currency: "GBP" }), "EUR", "2026-12-05")).toEqual({ price: "18.50", currency: "GBP", date: "2026-12-05", shop: "" })
    expect(purchaseDraft(wish({ title: "a" }), "EUR", "2026-12-05")).toEqual({ price: "", currency: "EUR", date: "2026-12-05", shop: "" })
  })
  it("reads prices with a comma or a point and rejects anything else", () => {
    expect(parsePrice(" 12,50 ")).toBe(12.5)
    expect(parsePrice("9")).toBe(9)
    expect(parsePrice("")).toBeNull()
    expect(parsePrice("12.345")).toBeNaN()
    expect(parsePrice("-3")).toBeNaN()
    expect(parsePrice("ten")).toBeNaN()
  })
  it("splits authors on commas and semicolons", () => {
    expect(parseAuthors("Terry Pratchett, Neil Gaiman; ")).toEqual(["Terry Pratchett", "Neil Gaiman"])
  })
  it("gives today's local date", () => {
    expect(todayIso(new Date(2026, 11, 5, 23, 30))).toBe("2026-12-05")
  })
})

describe("wish terms", () => {
  it("start from the item (or medium, no price, the site currency) and go back as API fields", () => {
    expect(termsOf(null, "EUR")).toEqual({ priority: "medium", target: "", currency: "EUR", notes: "" })
    const terms = termsOf(wish({ title: "a", priority: "high", target_price: 9, target_currency: "GBP", notes: "signed" }), "EUR")
    expect(terms).toEqual({ priority: "high", target: "9.00", currency: "GBP", notes: "signed" })
    expect(termsFields({ ...terms, target: "12,5", notes: "  " })).toEqual({ priority: "high", target_price: 12.5, target_currency: "GBP", notes: null })
    expect(termsFields({ ...terms, target: "" })).toEqual({ priority: "high", target_price: null, target_currency: null, notes: "signed" })
    expect(termsFields({ ...terms, target: "cheap" })).toBeNull()
  })
})
