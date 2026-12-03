import { describe, expect, it } from "vitest"
import { BOOK_COLUMNS, DEFAULT_COLUMNS, columnByKey, columnsFor, normaliseColumns, offeredColumns } from "./book-columns"

describe("book columns", () => {
  it("has unique keys, and every default exists in the catalogue", () => {
    const keys = BOOK_COLUMNS.map((c) => c.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const key of DEFAULT_COLUMNS) expect(columnByKey(key)).toBeDefined()
  })

  it("normaliseColumns drops unknown and duplicate keys but keeps the user's order", () => {
    expect(normaliseColumns(["title", "ghost", "cover", "title"])).toEqual(["title", "cover"])
  })

  it("falls back to the defaults when nothing valid is left", () => {
    expect(normaliseColumns([])).toEqual([...DEFAULT_COLUMNS])
    expect(normaliseColumns(["ghost"])).toEqual([...DEFAULT_COLUMNS])
  })
})

describe("columns only the owner can fill", () => {
  it("marks what a visitor gets as nothing: what was paid, when and where, notes, loans, shelf, the digital copy", () => {
    const hidden = BOOK_COLUMNS.filter((c) => c.ownerOnly).map((c) => c.key)
    expect(hidden.sort()).toEqual(["bought_at", "buy_date", "buy_price", "has_file", "lent_to", "location", "notes", "value_delta"])
  })

  it("leaves a visitor the public ones, in order, and an owner everything", () => {
    const keys = ["title", "buy_price", "rating", "notes"]
    expect(columnsFor(false, keys)).toEqual(["title", "rating"])
    expect(columnsFor(true, keys)).toEqual(keys)
    expect(offeredColumns(false).some((c) => c.ownerOnly)).toBe(false)
    expect(offeredColumns(true)).toHaveLength(BOOK_COLUMNS.length)
  })
})
