import { describe, expect, it } from "vitest"
import { bookSummarySchema } from "@/lib/api/schemas"
import { backdropColor, heroBook } from "./hero"

const book = (id: string) => bookSummarySchema.parse({ id, title: id })

describe("heroBook", () => {
  const books = [book("a"), book("b"), book("c")]

  it("shows the hovered book, or the first when nothing is hovered", () => {
    expect(heroBook(books, "b")?.id).toBe("b")
    expect(heroBook(books, null)?.id).toBe("a")
  })

  it("falls back to the first when the hovered book is no longer listed", () => {
    expect(heroBook(books, "gone")?.id).toBe("a")
    expect(heroBook([], null)).toBeUndefined()
  })
})

describe("backdropColor", () => {
  it("passes plain hex colours through and replaces anything else", () => {
    expect(backdropColor("#1f3a2e")).toBe("#1f3a2e")
    expect(backdropColor(" #abc ")).toBe("#abc")
    expect(backdropColor("url(javascript:alert(1))")).toBe("#8a6d2f")
    expect(backdropColor(null)).toBe("#8a6d2f")
  })
})
