import { describe, expect, it } from "vitest"
import { fitLayouts, rowsForHeight } from "./fit-layout"
import type { GridItem } from "./grid-layout"

const item = (id: string, x: number, y: number, w: number, h: number): GridItem => ({ id, x, y, w, h })
const byId = (items: GridItem[], id: string) => items.find((i) => i.id === id) as GridItem

describe("rowsForHeight", () => {
  // grid rows are 56px with a 16px gap: n rows are n*56 + (n-1)*16 = 72n - 16 px tall
  it.each([
    [0, 1],
    [40, 1],
    [56, 1],
    [57, 2],
    [128, 2],
    [129, 3],
    [416, 6],
    [417, 7],
  ])("a %ipx tall panel needs %i rows", (px, rows) => {
    expect(rowsForHeight(px, 56, 16)).toBe(rows)
  })
})

describe("fitLayouts", () => {
  const items = [item("kpi", 0, 0, 12, 3), item("insights", 0, 3, 12, 8), item("about", 0, 11, 12, 3)]

  it("shrinks a content-sized widget and pulls the widgets below it up", () => {
    const out = fitLayouts(items, { insights: 6 })
    expect(byId(out, "insights")).toMatchObject({ y: 3, h: 6 })
    expect(byId(out, "about")).toMatchObject({ y: 9, h: 3 })
    expect(byId(out, "kpi")).toMatchObject({ y: 0, h: 3 })
  })

  it("grows a widget whose content needs more rows and pushes the ones below down", () => {
    const out = fitLayouts(items, { insights: 10 })
    expect(byId(out, "insights")).toMatchObject({ y: 3, h: 10 })
    expect(byId(out, "about")).toMatchObject({ y: 13 })
  })

  it("leaves widgets in other columns alone", () => {
    const side = [item("a", 0, 0, 8, 6), item("note", 8, 0, 4, 6), item("below", 8, 6, 4, 3)]
    const out = fitLayouts(side, { note: 3 })
    expect(byId(out, "a")).toMatchObject({ x: 0, y: 0, h: 6 })
    expect(byId(out, "note")).toMatchObject({ x: 8, y: 0, h: 3 })
    expect(byId(out, "below")).toMatchObject({ x: 8, y: 3 })
  })

  it("keeps the stored layout for widgets that have not been measured yet", () => {
    expect(fitLayouts(items, {})).toEqual(items)
  })

  it("ignores measurements for ids that are not on the grid", () => {
    expect(fitLayouts(items, { ghost: 2 })).toEqual(items)
  })
})
