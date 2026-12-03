import { describe, expect, expectTypeOf, it } from "vitest"
import { bookInputSchema, type BookInput } from "./book"
import { bookCandidateSchema, type BookCandidate } from "./lookup"

/** What `booklib.providers.base.BookCandidate` serialises (the fields a provider can fill). */
const FROM_BACKEND = {
  title: "Piranesi",
  provider: "openlibrary",
  subtitle: null,
  authors: ["Susanna Clarke"],
  barcode: "9781635575637",
  isbn10: "1635575630",
  publisher: "Bloomsbury",
  published_date: "2020",
  language: "en",
  page_count: 272,
  summary: "A house with endless halls.",
  categories: ["Fantasy"],
  binding: "hardcover",
  dimensions: { height_mm: 220, width_mm: 150, thickness_mm: 25 },
  cover_url: "https://covers.example/p.jpg",
  provider_url: "https://example/p",
  list_price: "14.99",
  currency: "EUR",
  availability: "in_stock",
  community_rating: 4.2,
  community_ratings_count: 1200,
  confidence: 0.9,
  field_sources: { summary: "googlebooks" },
}

describe("bookCandidateSchema", () => {
  it("keeps what providers send", () => {
    const c = bookCandidateSchema.parse(FROM_BACKEND)
    expect(c).toMatchObject({ title: "Piranesi", provider: "openlibrary", page_count: 272, list_price: 14.99, community_rating: 4.2, confidence: 0.9, field_sources: { summary: "googlebooks" } })
  })

  it("has no fields a provider never fills in (they could only ever be blank)", () => {
    const c = bookCandidateSchema.parse(FROM_BACKEND)
    for (const never of ["series_name", "series_index", "edition", "tags", "live_price", "live_currency"]) expect(c, never).not.toHaveProperty(never)
    expectTypeOf<BookCandidate>().not.toHaveProperty("edition")
    expectTypeOf<BookCandidate>().not.toHaveProperty("live_price")
  })
})

describe("bookInputSchema", () => {
  it("does not let callers send the live price block (BookCreate forbids unknown fields)", () => {
    const input = bookInputSchema.parse({ title: "Dune", live_price: 9, live_currency: "EUR", live_source: "x", live_url: "u", live_availability: "in_stock" })
    expect(Object.keys(input).filter((k) => k.startsWith("live_"))).toEqual([])
    expectTypeOf<BookInput>().not.toHaveProperty("live_price")
    expectTypeOf<BookInput>().not.toHaveProperty("live_availability")
  })

  it("accepts metadata_source, which BookCreate does", () => {
    expect(bookInputSchema.parse({ title: "Dune", metadata_source: "openlibrary" }).metadata_source).toBe("openlibrary")
    expectTypeOf<BookInput>().toHaveProperty("metadata_source")
  })
})
