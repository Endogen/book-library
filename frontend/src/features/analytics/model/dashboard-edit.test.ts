import { describe, expect, it } from "vitest"
import type { Dashboard, Widget } from "@/lib/api/schemas/analytics"
import { appendWidget, duplicateName, duplicateWidget, growWidget, moveWidget, nudgeWidget, removeWidget, reorderWidget, resizeWidget, sameContent, shiftIn, stepWidth, uniqueName } from "./dashboard-edit"

const w = (id: string, x: number, y: number, ww = 4, h = 3, type: Widget["type"] = "bar"): Widget => ({ id, type, title: id, viz: {}, layout: { x, y, w: ww, h } })
const pos = (ws: Widget[]) => Object.fromEntries(ws.map((x) => [x.id, [x.layout.x, x.layout.y, x.layout.w, x.layout.h]]))

describe("move and resize", () => {
  const base = [w("a", 0, 0), w("b", 4, 0), w("c", 8, 0)]
  it("moves a widget and lets others settle around it", () => {
    const moved = moveWidget(base, "a", 8, 0)
    expect(pos(moved).a).toEqual([8, 0, 4, 3])
    expect(pos(moved).c[1]).toBeGreaterThan(0)
  })
  it("never leaves the grid", () => {
    expect(pos(moveWidget(base, "c", 30, 0)).c[0]).toBe(8)
    expect(pos(nudgeWidget(base, "a", -1, -1)).a.slice(0, 2)).toEqual([0, 0])
  })
  it("resizes within the minimum size", () => {
    expect(pos(resizeWidget(base, "a", 1, 1)).a.slice(2)).toEqual([3, 3])
    expect(pos(growWidget(base, "a", 1, 2)).a.slice(2)).toEqual([5, 5])
  })
  it("keeps KPI tiles small enough to stay a tile", () => {
    const kpis = [w("k", 0, 0, 3, 3, "kpi")]
    expect(pos(resizeWidget(kpis, "k", 1, 1)).k.slice(2)).toEqual([2, 2])
  })
})

describe("width stepper", () => {
  it("walks the preset widths and stops at the ends", () => {
    expect(stepWidth(4, 1)).toBe(6)
    expect(stepWidth(6, -1)).toBe(4)
    expect(stepWidth(12, 1)).toBe(12)
    expect(stepWidth(3, -1)).toBe(3)
    expect(stepWidth(5, 1)).toBe(6)
  })
})

describe("reorderWidget", () => {
  it("swaps reading order and flows the layout", () => {
    const next = reorderWidget([w("a", 0, 0, 12), w("b", 0, 3, 12)], "b", -1)
    expect(pos(next).b[1]).toBe(0)
    expect(pos(next).a[1]).toBe(3)
  })
  it("changes the reading order even when a narrow widget sits beside a wide one", () => {
    const order = (ws: Widget[]) => [...ws].sort((p, q) => p.layout.y - q.layout.y || p.layout.x - q.layout.x).map((x) => x.id)
    const list = [w("a", 0, 0, 8), w("c", 8, 0, 4), w("b", 0, 3, 6)]
    expect(order(reorderWidget(list, "b", -1))).toEqual(["a", "b", "c"])
    expect(order(reorderWidget(list, "c", 1))).toEqual(["a", "b", "c"])
    const wide = [w("a", 0, 0, 8), w("c", 8, 0, 4), w("b", 0, 3, 8)]
    expect(order(reorderWidget(wide, "b", -1))).toEqual(["a", "b", "c"])
  })
  it("is a no-op at the ends", () => {
    const list = [w("a", 0, 0, 12), w("b", 0, 3, 12)]
    expect(pos(reorderWidget(list, "a", -1))).toEqual(pos(list))
  })
})

describe("remove, duplicate, append, patch", () => {
  const base = [w("a", 0, 0, 12), w("b", 0, 3, 12)]
  it("removes and closes the gap", () => {
    const next = removeWidget(base, "a")
    expect(next.map((x) => x.id)).toEqual(["b"])
    expect(pos(next).b[1]).toBe(0)
  })
  it("duplicates with a fresh id and a copy title, without overlap", () => {
    const next = duplicateWidget(base, "a")
    expect(next).toHaveLength(3)
    const copy = next[2]
    expect(copy.id).not.toBe("a")
    expect(copy.title).toBe("a (copy)")
    expect(copy.layout.y).toBeGreaterThanOrEqual(6)
  })
  it("does not alias the source's query when duplicating", () => {
    const source = { ...w("a", 0, 0), query: { measures: ["books"], dimensions: [], filter: { op: "and" as const, children: [] }, sort: [], bucket_overrides: {} } }
    const next = duplicateWidget([source], "a")
    expect(next[1].query).toEqual(source.query)
    expect(next[1].query).not.toBe(source.query)
  })
  it("appends into the first free slot", () => {
    expect(pos(appendWidget([w("a", 0, 0, 6)], w("n", 0, 0, 6))).n.slice(0, 2)).toEqual([6, 0])
  })
})

describe("sameContent / duplicateName", () => {
  const d = (over: Partial<Dashboard> = {}): Dashboard => ({ id: "1", builtin: false, position: 0, name: "N", is_default: false, global_filter: { op: "and", children: [] }, widgets: [], ...over })
  it("compares what a save would send", () => {
    expect(sameContent(d(), d({ position: 3 }))).toBe(true)
    expect(sameContent(d(), d({ name: "M" }))).toBe(false)
    expect(sameContent(d(), d({ widgets: [w("a", 0, 0)] }))).toBe(false)
  })
  it("numbers repeated copies", () => {
    expect(duplicateName("Reading", ["Reading"])).toBe("Reading (copy)")
    expect(duplicateName("Reading", ["Reading", "Reading (copy)"])).toBe("Reading (copy 2)")
  })
})

describe("shiftIn", () => {
  it("swaps neighbours and leaves the ends alone", () => {
    expect(shiftIn(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"])
    expect(shiftIn(["a", "b", "c"], 1, 1)).toEqual(["a", "c", "b"])
    expect(shiftIn(["a", "b"], 0, -1)).toEqual(["a", "b"])
    expect(shiftIn(["a", "b"], 1, 1)).toEqual(["a", "b"])
  })
})

describe("uniqueName", () => {
  it("only numbers a name that is taken", () => {
    expect(uniqueName("Reading habits", [])).toBe("Reading habits")
    expect(uniqueName("Reading habits", ["Reading habits"])).toBe("Reading habits 2")
    expect(uniqueName("Reading habits", ["Reading habits", "Reading habits 2"])).toBe("Reading habits 3")
  })
})
