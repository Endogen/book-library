import { describe, expect, it } from "vitest"
import { wishItemSchema } from "@/lib/api/schemas"
import { wishFromCandidate, wishInputOf } from "./wish-input"

describe("wishFromCandidate", () => {
  it("keeps what the provider knows, as the backend wants it, and leaves the rest out", () => {
    const wish = wishFromCandidate({
      title: " Piranesi ",
      authors: ["Susanna Clarke", ""],
      barcode: "9781635575637",
      publisher: "Bloomsbury",
      published_date: "2020",
      language: "EN",
      page_count: 272,
      summary: null,
      categories: [],
      binding: "hardcover",
      cover_url: "https://covers.example/p.jpg",
      provider: "openlibrary",
      list_price: 18.999,
      currency: "eur",
      confidence: 1,
    })
    expect(wish).toEqual({
      title: "Piranesi",
      authors: ["Susanna Clarke"],
      barcode: "9781635575637",
      publisher: "Bloomsbury",
      published_date: "2020",
      language: "en",
      page_count: 272,
      binding: "hardcover",
      metadata_source: "openlibrary",
      cover_url: "https://covers.example/p.jpg",
      list_price: 19,
      list_currency: "EUR",
    })
  })

  it("drops values the backend would refuse instead of failing the add", () => {
    expect(wishFromCandidate({ title: "x", binding: "scroll", language: "German", page_count: "many", currency: "EUR" })).toEqual({ title: "x" })
  })

  it("reads the wizard's per-field choice (page count as text)", () => {
    expect(wishFromCandidate({ title: "x", page_count: "304" }).page_count).toBe(304)
  })
})

describe("wishInputOf", () => {
  it("is every writable field of an item and nothing the server computes", () => {
    const item = wishItemSchema.parse({ id: "w1", title: "Solaris", priority: "high", live_price: 9, owned_book_id: "b1", target_price: 10 })
    const input = wishInputOf(item)
    expect(input.title).toBe("Solaris")
    expect(input.priority).toBe("high")
    expect(input.target_price).toBe(10)
    expect(Object.keys(input)).not.toContain("live_price")
    expect(Object.keys(input)).not.toContain("owned_book_id")
    expect(Object.keys(input)).not.toContain("id")
  })
})
