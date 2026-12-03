import { describe, expect, it } from "vitest"
import { currentUrl, editHref, safeReturnTo } from "./return-to"

describe("safeReturnTo", () => {
  it("accepts same-site relative paths with a query", () => {
    expect(safeReturnTo("/?view=shelf&tag=classic")).toBe("/?view=shelf&tag=classic")
    expect(safeReturnTo("/analytics/overview")).toBe("/analytics/overview")
  })

  it.each([null, undefined, "", "books/1", "//evil.example/x", "/\\evil.example", "https://evil.example/", "javascript:alert(1)"])(
    "rejects %s",
    (value) => {
      expect(safeReturnTo(value)).toBeNull()
    },
  )
})

describe("currentUrl", () => {
  it("keeps path and query, popup parameter included, so the way back is the exact page", () => {
    expect(currentUrl("/", new URLSearchParams("view=shelf&tag=a&tag=b&book=42"))).toBe("/?view=shelf&tag=a&tag=b&book=42")
    expect(currentUrl("/books/42", new URLSearchParams(""))).toBe("/books/42")
  })
})

describe("editHref", () => {
  it("links to the edit page with the encoded origin", () => {
    expect(editHref("42", "/?view=shelf&tag=a")).toBe("/books/42/edit?from=%2F%3Fview%3Dshelf%26tag%3Da")
  })

  it("omits the parameter without an origin", () => {
    expect(editHref("42", null)).toBe("/books/42/edit")
  })
})
