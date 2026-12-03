import { describe, expect, it } from "vitest"
import { FIXTURE_BOOKS, toApiBook } from "../../../../fixtures/books"
import type { Book } from "@/lib/api/schemas"
import { isCollectorMeaningful, planSections } from "./sections"

const fixture = (id: string): Book => toApiBook(FIXTURE_BOOKS.find((b) => b.id === id)!)
const bare = (over: Partial<Book> = {}): Book => ({
  ...fixture("b02"),
  summary: null,
  publisher: null,
  language: null,
  binding: null,
  dimensions: null,
  barcode: null,
  page_count: null,
  published_date: null,
  rarity: null,
  rating: null,
  tags: [],
  categories: [],
  condition: null,
  read_status: "unread",
  files: [],
  price_history: [],
  live_price: null,
  buy_price: null,
  ...over,
})
const visitor = { authenticated: false, hasRelated: false }

describe("planSections", () => {
  it("shows nothing but what is populated for visitors", () => {
    expect(planSections(bare({ summary: "A tale." }), visitor)).toEqual(["about"])
    expect(planSections(bare(), visitor)).toEqual([])
  })

  it("counts any single measured size as something worth an About section", () => {
    const only = (key: "height_mm" | "width_mm" | "thickness_mm") => bare({ dimensions: { height_mm: null, width_mm: null, thickness_mm: null, [key]: 30 } })
    for (const key of ["height_mm", "width_mm", "thickness_mm"] as const) expect(planSections(only(key), visitor)).toEqual(["about"])
  })

  it("gives the owner add-affordances for collector, market and files", () => {
    expect(planSections(bare(), { authenticated: true, hasRelated: false })).toEqual(["collector", "market", "files"])
  })

  it("puts a readable digital copy ahead of the facts ledger", () => {
    const plan = planSections(fixture("b01"), visitor)
    expect(plan.indexOf("files")).toBeLessThan(plan.indexOf("facts"))
    expect(plan[0]).toBe("about")
  })

  it("lifts collector and market for rare, signed or first-edition books", () => {
    const rare = bare({ summary: "x", barcode: "9780441013593", rarity: "legendary", is_first_edition: true, live_price: 20, buy_price: 10, tags: ["a"] })
    const plan = planSections(rare, visitor)
    expect(plan.indexOf("collector")).toBeLessThan(plan.indexOf("facts"))
    expect(plan.indexOf("market")).toBeLessThan(plan.indexOf("facts"))
  })

  it("ends with related when the collection has any", () => {
    expect(planSections(fixture("b03"), { authenticated: false, hasRelated: true }).at(-1)).toBe("related")
  })
})

describe("isCollectorMeaningful", () => {
  it("ignores an unread, otherwise empty book", () => {
    expect(isCollectorMeaningful(bare())).toBe(false)
    expect(isCollectorMeaningful(bare({ is_signed: true }))).toBe(true)
    expect(isCollectorMeaningful(bare({ read_status: "reading" }))).toBe(true)
  })
})
