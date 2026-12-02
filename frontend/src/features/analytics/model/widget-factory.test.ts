import { describe, expect, it } from "vitest"
import type { AnalyticsCatalog, Widget } from "@/lib/api/schemas/analytics"
import { defaultExplorerState } from "./explorer-state"
import { defaultSize, placeWidget, titleFor, widgetId, withWidget } from "./widget-factory"

const catalog = { measures: [{ key: "books", label: "Books" }, { key: "pages", label: "Pages" }], dimensions: [{ key: "author", label: "Author" }] } as unknown as AnalyticsCatalog

const widget = (id: string, y: number, h: number): Widget => ({ id, type: "bar", title: id, viz: {}, layout: { x: 0, y, w: 6, h } }) as Widget

describe("titleFor", () => {
  it("names measures and group-by fields", () => {
    expect(titleFor({ ...defaultExplorerState(), measures: ["books", "pages"], group: ["author"], split: null }, catalog)).toBe("Books and Pages by Author")
    expect(titleFor({ ...defaultExplorerState(), group: [], split: null }, catalog)).toBe("Books")
  })
})

describe("sizes and placement", () => {
  it("gives KPIs a small tile and tables the full width", () => {
    expect(defaultSize("kpi")).toEqual({ w: 3, h: 3 })
    expect(defaultSize("table").w).toBe(12)
    expect(defaultSize("bar")).toEqual({ w: 6, h: 6 })
  })
  it("places a new widget below the lowest one", () => {
    const w = placeWidget([widget("a", 0, 4), widget("b", 4, 6)], { type: "donut", title: "T", query: { measures: ["books"], dimensions: ["author"] } })
    expect(w.layout).toEqual({ x: 0, y: 10, w: 4, h: 6 })
    expect(w.query?.filter).toEqual({ op: "and", children: [] })
  })
  it("makes unique ids", () => expect(new Set([widgetId([]), widgetId([]), widgetId([])]).size).toBe(3))
  it("takes the first free slot when adding", () => {
    const next = withWidget([widget("a", 0, 4)], { ...widget("n", 0, 3), layout: { x: 0, y: 0, w: 6, h: 3 } })
    expect(next.find((x) => x.id === "n")?.layout).toEqual({ x: 6, y: 0, w: 6, h: 3 })
  })
})
