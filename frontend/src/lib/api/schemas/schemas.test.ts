import { describe, expect, it } from "vitest"
import { bookPageSchema, bookSchema, facetsSchema } from "./index"

describe("book schemas (validation at the API boundary)", () => {
  it("fills defaults so UI code never meets undefined", () => {
    const b = bookSchema.parse({ id: "1", title: "Dune" })
    expect(b.authors).toEqual([])
    expect(b.rating).toBeNull()
    expect(b.files).toEqual([])
    expect(b.is_signed).toBe(false)
  })

  it("coerces Decimal-as-string numbers from Pydantic", () => {
    const b = bookSchema.parse({ id: "1", title: "T", rating: "4.5", buy_price: "12.00", series_index: 2 })
    expect(b.rating).toBe(4.5)
    expect(b.buy_price).toBe(12)
    expect(b.series_index).toBe(2)
  })

  it("rejects unknown enum values", () => {
    expect(bookSchema.safeParse({ id: "1", title: "T", rarity: "mythic" }).success).toBe(false)
  })

  it("parses list envelopes", () => {
    const page = bookPageSchema.parse({ items: [{ id: "1", title: "T" }], total: 1, limit: 60, offset: 0 })
    expect(page.items[0].title).toBe("T")
  })

  it("normalises facet rows regardless of value/name key", () => {
    const f = facetsSchema.parse({ tags: [{ value: "scifi", count: 3 }], authors: [{ name: "Herbert", count: 1 }] })
    expect(f.tags[0]).toEqual({ value: "scifi", count: 3 })
    expect(f.authors[0].value).toBe("Herbert")
    expect(f.languages).toEqual([])
  })
})
