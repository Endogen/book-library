import { describe, expect, it } from "vitest"
import { BOOK_COLUMNS, DEFAULT_COLUMNS, columnByKey, normaliseColumns } from "./book-columns"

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
