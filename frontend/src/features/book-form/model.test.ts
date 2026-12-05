import { describe, expect, it } from "vitest"
import { FIXTURE_BOOKS } from "../../../fixtures/books"
import { ApiError } from "@/lib/api/errors"
import { EMPTY_VALUES, bookFormSchema, diffPayload, fieldErrorsFromApi, isCalendarDate, toPayload, valuesFromBook, type BookFormValues } from "./model"

const valid = (over: Partial<BookFormValues> = {}): BookFormValues => ({ ...EMPTY_VALUES, title: "Dune", ...over })
const issues = (values: BookFormValues) => {
  const r = bookFormSchema.safeParse(values)
  return r.success ? {} : Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message]))
}

describe("bookFormSchema", () => {
  it("accepts the minimal book", () => {
    expect(issues(valid())).toEqual({})
  })
  it("requires a title", () => {
    expect(issues(valid({ title: "   " })).title).toBe("Title is required")
  })
  it("validates the barcode checksum but tolerates hyphens and ISBN-10", () => {
    expect(issues(valid({ barcode: "978-0-441-01359-3" }))).toEqual({})
    expect(issues(valid({ barcode: "0441013597" }))).toEqual({})
    expect(issues(valid({ barcode: "9780441013594" })).barcode).toMatch(/not a valid/)
  })
  it("range-checks numbers, ratings, dates and currency", () => {
    const bad = issues(
      valid({ page_count: "-3", rating: 6, published_date: "20-1", language: "english", buy_price: "x", buy_currency: "EU", buy_date: "2024-13-40", height_mm: "0" }),
    )
    expect(Object.keys(bad).sort()).toEqual(["buy_currency", "buy_date", "buy_price", "height_mm", "language", "page_count", "published_date", "rating"])
  })
  it("accepts decimal commas and partial dates", () => {
    expect(issues(valid({ buy_price: "12,50", published_date: "1965-08", series_index: "1,5", page_count: "412" }))).toEqual({})
  })
  it("accepts an ISBN pasted with its label", () => {
    expect(issues(valid({ barcode: "ISBN-13: 9780441172719" }))).toEqual({})
    expect(toPayload(valid({ barcode: "ISBN-13: 9780441172719" })).barcode).toBe("9780441172719")
  })
  it("rejects days that do not exist instead of rolling them over", () => {
    expect(issues(valid({ buy_date: "2024-02-30" })).buy_date).toMatch(/real date/)
    expect(issues(valid({ read_date: "2023-02-29" })).read_date).toMatch(/real date/)
    expect(issues(valid({ buy_date: "2024-02-29" }))).toEqual({})
  })
  it("isCalendarDate checks the shape and the day", () => {
    expect(isCalendarDate("2024-03-18")).toBe(true)
    expect(isCalendarDate("2024-04-31")).toBe(false)
    expect(isCalendarDate("2024-3-18")).toBe(false)
  })
  it("rejects fractional page counts", () => {
    expect(issues(valid({ page_count: "12.5" })).page_count).toMatch(/whole number/)
  })
})

describe("toPayload", () => {
  it("trims, nulls blanks, normalises the barcode and converts numerals", () => {
    const p = toPayload(valid({ title: "  Dune ", subtitle: " ", barcode: "0-441-01359-7", page_count: "412", series_index: "1,5", language: "EN", buy_currency: "eur", authors: [" Frank Herbert ", "", "Frank Herbert"] }))
    expect(p).toMatchObject({ title: "Dune", subtitle: null, barcode: "9780441013593", page_count: 412, series_index: 1.5, language: "en", buy_currency: "EUR", authors: ["Frank Herbert"] })
  })
  it("sends dimensions only when one is set", () => {
    expect(toPayload(valid()).dimensions).toBeNull()
    expect(toPayload(valid({ height_mm: "198", thickness_mm: "30" })).dimensions).toEqual({ height_mm: 198, width_mm: null, thickness_mm: 30 })
  })
})

describe("review and current page", () => {
  it("loads both from the book and sends the review as text", () => {
    const pride = valuesFromBook(FIXTURE_BOOKS.find((b) => b.id === "b03")!)
    expect(pride.current_page).toBe("214")
    expect(valuesFromBook(FIXTURE_BOOKS[0]).review).toMatch(/^A slow, enormous build/)
    expect(toPayload(valid({ review: "  Loved it. " })).review).toBe("Loved it.")
    expect(toPayload(valid({ review: " " })).review).toBeNull()
  })
  it("sends the page only while reading (the server keeps it only for an open read)", () => {
    expect(toPayload(valid({ read_status: "reading", current_page: "120" })).current_page).toBe(120)
    expect(toPayload(valid({ read_status: "read", current_page: "120" })).current_page).toBeNull()
  })
  it("checks the page like the server (a whole number, 0 to 100000)", () => {
    expect(issues(valid({ read_status: "reading", current_page: "12.5" })).current_page).toBeDefined()
    expect(issues(valid({ read_status: "reading", current_page: "100001" })).current_page).toBeDefined()
    expect(issues(valid({ read_status: "reading", current_page: "" })).current_page).toBeUndefined()
  })
})

describe("diffPayload", () => {
  const book = valuesFromBook(FIXTURE_BOOKS[0])
  it("is empty for an untouched form", () => {
    expect(diffPayload(book, { ...book })).toEqual({})
  })
  it("contains only the changed fields", () => {
    expect(diffPayload(book, { ...book, title: "New title", tags: [...book.tags, "fresh"], is_signed: !book.is_signed })).toEqual({
      title: "New title",
      tags: [...book.tags, "fresh"],
      is_signed: !book.is_signed,
    })
  })
  it("sends null to clear a field and ignores whitespace-only edits", () => {
    expect(diffPayload({ ...book, publisher: "Ace" }, { ...book, publisher: "" })).toEqual({ publisher: null })
    expect(diffPayload({ ...book, notes: "x" }, { ...book, notes: "x  " })).toEqual({})
  })
  it("treats an author reorder as a change and a dimension change as one dimensions object", () => {
    expect(diffPayload({ ...book, authors: ["A", "B"] }, { ...book, authors: ["B", "A"] })).toEqual({ authors: ["B", "A"] })
    expect(diffPayload({ ...book, height_mm: "200" }, { ...book, height_mm: "210" }).dimensions).toMatchObject({ height_mm: 210 })
  })
})

describe("fieldErrorsFromApi", () => {
  it("maps the backend 422 envelope onto form fields", () => {
    const error = new ApiError(422, "validation_error", "bad", {
      errors: [
        { loc: ["body", "barcode"], message: "Value error, bad checksum", type: "value_error" },
        { loc: ["body", "dimensions", "height_mm"], message: "Input should be greater than 0", type: "greater_than" },
        { loc: ["body", "mystery"], message: "ignored", type: "x" },
      ],
    })
    expect(fieldErrorsFromApi(error)).toEqual({ barcode: "bad checksum", height_mm: "Input should be greater than 0" })
  })
  it("ignores other errors", () => {
    expect(fieldErrorsFromApi(new ApiError(500, "internal_error", "x"))).toEqual({})
    expect(fieldErrorsFromApi(new Error("x"))).toEqual({})
  })
})
