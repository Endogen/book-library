import { describe, expect, it } from "vitest"
import { formatBytes, formatCurrency, pluralize } from "./format"

describe("formatBytes", () => {
  it("scales through the units with one decimal below 10", () => {
    expect(formatBytes(0)).toBe("0 B")
    expect(formatBytes(1023)).toBe("1023 B")
    expect(formatBytes(1536)).toBe("1.5 KB")
    expect(formatBytes(200 * 1024 * 1024)).toBe("200 MB")
    expect(formatBytes(5 * 1024 ** 3)).toBe("5.0 GB")
  })

  it("never shows 1024 of a unit: it moves up to the next one", () => {
    expect(formatBytes(1024 * 1024 - 1)).toBe("1.0 MB")
    expect(formatBytes(1024 ** 3 - 1)).toBe("1.0 GB")
  })
})

describe("formatCurrency and pluralize", () => {
  it("formats, and falls back for an unknown currency code", () => {
    expect(formatCurrency(null, "EUR")).toBe("—")
    expect(formatCurrency(12.5, "EUR", "en")).toBe("€12.50")
    expect(formatCurrency(12.5, "??", "en")).toBe("12.50 ??")
  })

  it("pluralizes", () => {
    expect(pluralize(1, "book")).toBe("1 book")
    expect(pluralize(3, "book")).toBe("3 books")
    expect(pluralize(2, "shelf", "shelves")).toBe("2 shelves")
  })
})
