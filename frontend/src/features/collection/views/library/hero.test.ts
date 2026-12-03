import { describe, expect, it } from "vitest"
import { bookSummarySchema } from "@/lib/api/schemas"
import { backdropColor, blurb, heroBook } from "./hero"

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

describe("blurb", () => {
  it("is the first sentence of the description", () => {
    expect(blurb("A farm revolts against its owner. The pigs take over. Things go wrong.")).toBe("A farm revolts against its owner.")
  })

  it("collapses whitespace and tolerates a missing description", () => {
    expect(blurb("  Two  lines   of text without a stop  ")).toBe("Two lines of text without a stop")
    expect(blurb(null)).toBeNull()
    expect(blurb("   ")).toBeNull()
  })

  it("cuts a long run-on at a word and adds an ellipsis", () => {
    const long = `${"word ".repeat(80)}end`
    const out = blurb(long, 60) as string
    expect(out.length).toBeLessThanOrEqual(61)
    expect(out.endsWith("…")).toBe(true)
    expect(out).not.toMatch(/wor…$/)
  })

  it("does not stop at an abbreviation-length first sentence", () => {
    expect(blurb("Dr. Who travels in time and space across many strange worlds.")).toBe("Dr. Who travels in time and space across many strange worlds.")
  })
})
