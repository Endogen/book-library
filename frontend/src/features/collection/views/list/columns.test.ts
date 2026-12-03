import { describe, expect, it } from "vitest"
import { BOOK_COLUMNS } from "@/lib/book-columns"
import { bookSummarySchema } from "@/lib/api/schemas"
import { COLUMN_SPECS, formatDate, formatDelta, needsDetail, plainValue, valueDelta, type ListRow } from "./columns"

const row: ListRow = bookSummarySchema.parse({
  id: "b1",
  title: "The Name of the Rose",
  authors: ["Umberto Eco", "William Weaver"],
  tags: ["mystery", "medieval"],
  categories: ["Fiction"],
  rarity: "very_rare",
  read_status: "read",
  published_date: "1980-09",
  page_count: 512,
  buy_price: 20,
  buy_currency: "EUR",
  live_price: 25,
  live_currency: "EUR",
  has_file: true,
  dimensions: { height_mm: 210.4, width_mm: 140, thickness_mm: null },
})

describe("catalogue coverage", () => {
  it("has layout facts for every offered column", () => {
    for (const { key } of BOOK_COLUMNS) expect(COLUMN_SPECS[key], key).toBeDefined()
  })

  it("gives every column room for its own heading (uppercase, letter-spaced, plus the sort arrow)", () => {
    for (const { key, label } of BOOK_COLUMNS) {
      const spec = COLUMN_SPECS[key]
      if (spec.fixed) continue
      const needed = Math.ceil(label.length * 8.6 + 24 + (spec.sort ? 20 : 0))
      expect(spec.width, `${label} needs ${needed}px`).toBeGreaterThanOrEqual(needed)
    }
  })

  it("only maps columns to server sort keys the backend knows", () => {
    const sortable = Object.entries(COLUMN_SPECS).filter(([, s]) => s.sort)
    expect(sortable.map(([k]) => k).sort()).toEqual(["authors", "buy_price", "created_at", "page_count", "published_date", "rarity", "rating", "title"])
  })
})

describe("needsDetail", () => {
  it("is true only for fields missing from the list payload", () => {
    expect(needsDetail(["title", "tags"])).toBe(false)
    expect(needsDetail(["title", "notes"])).toBe(true)
  })
})

describe("formatDate", () => {
  it("handles full, partial and empty dates", () => {
    expect(formatDate("2021-03-09")).toBe("9 Mar 2021")
    expect(formatDate("2021-03-09T10:00:00Z")).toBe("9 Mar 2021")
    expect(formatDate("1980-09")).toBe("Sep 1980")
    expect(formatDate("1980")).toBe("1980")
    expect(formatDate(null)).toBe("—")
    expect(formatDate("circa 1800")).toBe("circa 1800")
  })
})

describe("value helpers", () => {
  it("exports the size in centimetres with unknown parts marked", () => {
    expect(plainValue("dimensions", row)).toBe("21.0 × 14.0 × ? cm")
    expect(plainValue("dimensions", { ...row, dimensions: null })).toBe("")
  })

  it("computes the value change against what was paid", () => {
    expect(valueDelta(row)).toBeCloseTo(0.25)
    expect(formatDelta(0.25)).toBe("+25.0%")
    expect(formatDelta(-0.1234)).toBe("-12.3%")
    expect(formatDelta(null)).toBe("—")
    expect(valueDelta({ buy_price: 0, live_price: 5 })).toBeNull()
    expect(valueDelta({ buy_price: null, live_price: 5 })).toBeNull()
  })
})

describe("plainValue", () => {
  it("renders each kind of field as text", () => {
    expect(plainValue("title", row)).toBe("The Name of the Rose")
    expect(plainValue("authors", row)).toBe("Umberto Eco; William Weaver")
    expect(plainValue("tags", row)).toBe("mystery; medieval")
    expect(plainValue("rarity", row)).toBe("Very rare")
    expect(plainValue("has_file", row)).toBe("yes")
    expect(plainValue("page_count", row)).toBe("512")
    expect(plainValue("published_date", row)).toBe("1980-09")
    expect(plainValue("value_delta", row)).toBe("+25.0%")
    expect(plainValue("buy_price", row, "en")).toContain("20")
    expect(plainValue("subtitle", row)).toBe("")
    expect(plainValue("notes", row)).toBe("")
  })

  it("renders every catalogue column as a plain string, never an object dump", () => {
    const full: ListRow = { ...row, spine_color: "#334455", series_name: "Rose", series_index: 2, notes: "n", language: "it", publisher: "Bompiani" }
    for (const { key } of BOOK_COLUMNS) expect(plainValue(key, full), key).not.toContain("[object")
    expect(plainValue("spine_color", full)).toBe("#334455")
    expect(plainValue("series_index", full)).toBe("2")
    expect(plainValue("language", full)).toBe("it")
  })

  it("is empty for a column the row does not carry", () => {
    expect(plainValue("no_such_column", row)).toBe("")
  })
})
