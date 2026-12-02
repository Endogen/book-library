import { describe, expect, it } from "vitest"
import { fitInto, matchBoxes, occurrences, pageText, snippetAt, type PdfTextItem } from "./pdf-text"

const item = (str: string, x = 100, y = 700, width = 100, height = 12): PdfTextItem => ({ str, transform: [12, 0, 0, 12, x, y], width, height })

describe("fitInto", () => {
  it("contains a page in a box", () => {
    expect(fitInto({ width: 600, height: 800 }, { width: 300, height: 600 })).toEqual({ width: 300, height: 400, scale: 0.5 })
    expect(fitInto({ width: 600, height: 800 }, { width: 600, height: 300 })).toEqual({ width: 225, height: 300, scale: 0.375 })
  })
  it("survives a degenerate page", () => {
    expect(fitInto({ width: 0, height: 0 }, { width: 10, height: 20 })).toEqual({ width: 10, height: 20, scale: 1 })
  })
})

describe("pageText", () => {
  it("joins items and collapses whitespace", () => {
    expect(pageText([item("Hello  "), item("world")])).toBe("Hello world")
  })
})

describe("matchBoxes", () => {
  it("places a box proportionally inside the item", () => {
    const [b] = matchBoxes([item("abcdefghij", 100, 700, 100)], "cde")
    expect(b.x).toBeCloseTo(120)
    expect(b.w).toBeCloseTo(30)
    expect(b.y).toBeLessThan(700)
    expect(b.h).toBeGreaterThan(12)
  })
  it("finds repeated matches case-insensitively and ignores empty queries", () => {
    expect(matchBoxes([item("Ab ab AB")], "ab")).toHaveLength(3)
    expect(matchBoxes([item("abc")], "  ")).toEqual([])
  })
})

describe("snippetAt and occurrences", () => {
  const text = "x".repeat(100) + "needle" + "y".repeat(100)
  it("adds ellipses where text was cut", () => {
    const s = snippetAt(text, 100, 6)
    expect(s.startsWith("…")).toBe(true)
    expect(s.endsWith("…")).toBe(true)
    expect(s).toContain("needle")
    expect(snippetAt("short", 0, 5)).toBe("short")
  })
  it("limits the number of hits", () => {
    expect(occurrences("aaaa aaaa aaaa", "aaaa", 2)).toEqual([0, 5])
    expect(occurrences("abc", "", 5)).toEqual([])
  })
})
