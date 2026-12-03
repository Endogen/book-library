import { describe, expect, it } from "vitest"
import { SELECT_WIDTH, fillWidths, pinnedLefts } from "./layout"

const cover = { width: 72, fixed: true }
const title = { width: 280, fixed: false }
const authors = { width: 200, fixed: false }

describe("pinnedLefts", () => {
  it("pins the cover together with the title when they fit", () => {
    expect(pinnedLefts([cover, title, authors], 800)).toEqual([SELECT_WIDTH, SELECT_WIDTH + 72])
  })

  it("pins only the first column when more would crowd the screen", () => {
    expect(pinnedLefts([cover, title, authors], 500)).toEqual([SELECT_WIDTH])
  })

  it("pins just the first column when it is already a text column", () => {
    expect(pinnedLefts([title, authors], 1200)).toEqual([SELECT_WIDTH])
  })

  it("pins nothing for an empty table", () => {
    expect(pinnedLefts([], 800)).toEqual([])
  })
})

describe("fillWidths", () => {
  const columns = [
    { id: "cover", width: 72 },
    { id: "title", width: 280 },
    { id: "authors", width: 200 },
  ]
  const spec = (id: string) => (id === "cover" ? { fixed: true, min: 72 } : { min: 140 })
  const none = new Set<string>()
  const total = (cols: { width: number }[]) => SELECT_WIDTH + cols.reduce((sum, c) => sum + c.width, 0)
  const widths = (cols: { id: string; width: number }[]) => Object.fromEntries(cols.map((c) => [c.id, c.width]))

  it("leaves columns alone when they fit, however much room is left", () => {
    expect(fillWidths(columns, 2000, spec, none)).toEqual(columns)
    expect(fillWidths(columns, total(columns), spec, none)).toEqual(columns)
  })

  it("shrinks the unsized columns in proportion to their slack until the table fits", () => {
    const out = fillWidths(columns, total(columns) - 100, spec, none)
    expect(widths(out).cover).toBe(72)
    expect(total(out)).toBeLessThanOrEqual(total(columns) - 100)
    expect(total(out)).toBeGreaterThan(total(columns) - 104)
    expect(widths(out).title).toBeGreaterThan(widths(out).authors)
  })

  it("stops at 60% of a column (or its minimum), then the table has to scroll", () => {
    const out = fillWidths(columns, 300, spec, none)
    expect(widths(out)).toEqual({ cover: 72, title: 168, authors: 140 })
  })

  it("keeps the columns the owner sized, and the one being dragged", () => {
    const out = fillWidths(columns, total(columns) - 100, spec, new Set(["title"]))
    expect(widths(out).title).toBe(280)
    expect(widths(out).authors).toBe(140)
    expect(widths(fillWidths(columns, total(columns) - 40, spec, none, "title")).title).toBe(280)
  })

  it("does nothing before the table has been measured", () => {
    expect(fillWidths(columns, 0, spec, none)).toEqual(columns)
  })
})
