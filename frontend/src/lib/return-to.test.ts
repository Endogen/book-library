import { describe, expect, it } from "vitest"
import { collectionReturnUrl, editHref, safeReturnTo } from "./return-to"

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

describe("collectionReturnUrl", () => {
  it("drops the book popup parameter but keeps view, filters and sort", () => {
    expect(collectionReturnUrl("/", new URLSearchParams("view=shelf&tag=a&tag=b&sort=-added&book=42"))).toBe("/?view=shelf&tag=a&tag=b&sort=-added")
  })

  it("returns the bare path when only the popup parameter was set", () => {
    expect(collectionReturnUrl("/", new URLSearchParams("book=42"))).toBe("/")
  })

  it("falls back to the collection root when the popup was an intercepted /books/<id> route", () => {
    expect(collectionReturnUrl("/books/42", new URLSearchParams(""))).toBe("/")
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
