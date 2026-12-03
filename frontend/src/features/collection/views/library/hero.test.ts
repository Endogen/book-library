import { describe, expect, it } from "vitest"
import { bookSummarySchema } from "@/lib/api/schemas"
import { backdropColor, blurb, heroBook, heroFacts } from "./hero"

const book = (id: string) => bookSummarySchema.parse({ id, title: id })

describe("heroBook", () => {
  const books = [book("a"), book("b"), book("c")]

  it("shows the hovered book, or the first when nothing is hovered", () => {
    expect(heroBook(books, "b")?.id).toBe("b")
    expect(heroBook(books, null)?.id).toBe("a")
  })

  it("falls back to the first when the hovered book is no longer listed", () => {
    expect(heroBook(books, "gone")?.id).toBe("a")
    expect(heroBook([], null)).toBeUndefined()
  })
})

describe("backdropColor", () => {
  it("passes plain hex colours through and replaces anything else", () => {
    expect(backdropColor("#1f3a2e")).toBe("#1f3a2e")
    expect(backdropColor(" #abc ")).toBe("#abc")
    expect(backdropColor("url(javascript:alert(1))")).toBe("#8a6d2f")
    expect(backdropColor(null)).toBe("#8a6d2f")
  })
})

describe("blurb", () => {
  it("is the first sentence of the description", () => {
    expect(blurb("A farm revolts against its owner. The pigs take over. Things go wrong.")).toBe("A farm revolts against its owner.")
  })

  it("collapses whitespace and tolerates a missing description", () => {
    expect(blurb("  Two  lines   of text without a stop  ")).toBe("Two lines of text without a stop")
    expect(blurb(null)).toBeNull()
    expect(blurb("   ")).toBeNull()
  })

  it("cuts a long run-on at a word and adds an ellipsis", () => {
    const long = `${"word ".repeat(80)}end`
    const out = blurb(long, 60) as string
    expect(out.length).toBeLessThanOrEqual(61)
    expect(out.endsWith("…")).toBe(true)
    expect(out).not.toMatch(/wor…$/)
  })

  it("does not stop at an abbreviation-length first sentence", () => {
    expect(blurb("Dr. Who travels in time and space across many strange worlds.")).toBe("Dr. Who travels in time and space across many strange worlds.")
  })
})

describe("heroFacts", () => {
  const full = bookSummarySchema.parse({
    id: "x",
    title: "The Two Towers",
    series_name: "The Lord of the Rings",
    series_index: 2,
    published_date: "1954-11-11",
    publisher: "Allen & Unwin",
    language: "en",
    binding: "hardcover",
    condition: "very_good",
    is_signed: true,
    is_first_edition: true,
    categories: ["Fantasy", "Classic", "Adventure", "Epic"],
    buy_price: 12.5,
    buy_currency: "EUR",
    live_price: 40,
    live_currency: "EUR",
    dimensions: { height_mm: 240, width_mm: 160, thickness_mm: 32 },
  })

  it("lists what the row carries, in a fixed order, humanised", () => {
    const facts = heroFacts(full, "cm", "en")
    expect(facts.series).toBe("The Lord of the Rings · No. 2")
    expect(facts.flags).toEqual(["Signed", "First edition"])
    expect(facts.categories).toEqual(["Fantasy", "Classic", "Adventure"])
    expect(facts.ledger.map((f) => f.label)).toEqual(["Published", "Publisher", "Language", "Binding", "Size", "Condition", "Paid", "Worth now"])
    expect(facts.ledger.find((f) => f.label === "Published")?.value).toBe("1954")
    expect(facts.ledger.find((f) => f.label === "Condition")?.value).toBe("Very good")
    expect(facts.ledger.find((f) => f.label === "Size")?.value).toBe("24.0 × 16.0 × 3.2 cm")
    expect(facts.ledger.find((f) => f.label === "Paid")?.value).toContain("12.50")
  })

  it("leaves out what is not known", () => {
    const bare = heroFacts(bookSummarySchema.parse({ id: "y", title: "Bare" }), "cm", "en")
    expect(bare).toEqual({ series: null, flags: [], categories: [], ledger: [] })
  })

  it("names a series without an index, and shows sizes in the chosen unit", () => {
    const facts = heroFacts(bookSummarySchema.parse({ id: "z", title: "Z", series_name: "Discworld", dimensions: { height_mm: 254, width_mm: null, thickness_mm: null } }), "in", "en")
    expect(facts.series).toBe("Discworld")
    expect(facts.ledger.find((f) => f.label === "Size")?.value).toContain("in")
  })
})
