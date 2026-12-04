import { describe, expect, it } from "vitest"
import { COLS, addItem, bottomOf, collides, compact, flow, moveItem, resizeItem, snapDelta, swapOrder, type GridItem } from "./grid-layout"

const item = (id: string, x: number, y: number, w: number, h: number, extra: Partial<GridItem> = {}): GridItem => ({ id, x, y, w, h, ...extra })
const pos = (items: GridItem[]) => Object.fromEntries(items.map((i) => [i.id, [i.x, i.y, i.w, i.h]]))

describe("collides", () => {
  it("detects overlap but not touching edges", () => {
    expect(collides(item("a", 0, 0, 4, 2), item("b", 3, 1, 4, 2))).toBe(true)
    expect(collides(item("a", 0, 0, 4, 2), item("b", 4, 0, 4, 2))).toBe(false)
    expect(collides(item("a", 0, 0, 4, 2), item("b", 0, 2, 4, 2))).toBe(false)
    expect(collides(item("a", 0, 0, 4, 2), item("a", 0, 0, 4, 2))).toBe(false)
  })
})

describe("compact", () => {
  it("pulls items up into holes without reordering rows", () => {
    const out = compact([item("a", 0, 0, 6, 2), item("b", 0, 5, 6, 2), item("c", 6, 3, 6, 2)])
    expect(pos(out)).toEqual({ a: [0, 0, 6, 2], b: [0, 2, 6, 2], c: [6, 0, 6, 2] })
  })

  it("is idempotent", () => {
    const once = compact([item("a", 0, 0, 3, 3), item("b", 3, 4, 3, 3), item("c", 0, 7, 12, 2)])
    expect(compact(once)).toEqual(once)
  })
})

describe("moveItem", () => {
  const base = [item("a", 0, 0, 6, 3), item("b", 6, 0, 6, 3), item("c", 0, 3, 12, 3)]

  it("pushes colliding items down and keeps the layout gap-free", () => {
    const out = moveItem(base, "b", 0, 0)
    expect(out.find((i) => i.id === "b")).toMatchObject({ x: 0, y: 0 })
    expect(out.find((i) => i.id === "a")).toMatchObject({ x: 0, y: 3 })
    expect(out.find((i) => i.id === "c")?.y).toBeGreaterThanOrEqual(6)
    for (const a of out) for (const b of out) expect(collides(a, b)).toBe(false)
  })

  it("clamps into the grid", () => {
    const out = moveItem(base, "a", 99, -4)
    expect(out.find((i) => i.id === "a")).toMatchObject({ x: COLS - 6, y: 0 })
  })

  it("does not mutate its input", () => {
    const copy = JSON.stringify(base)
    moveItem(base, "a", 3, 3)
    expect(JSON.stringify(base)).toBe(copy)
  })

  it("ignores unknown ids", () => {
    expect(moveItem(base, "zzz", 1, 1)).toEqual(compact(base))
  })
})

describe("resizeItem", () => {
  it("grows within the grid and pushes neighbours below", () => {
    const out = resizeItem([item("a", 0, 0, 4, 3), item("b", 0, 3, 4, 3)], "a", 4, 5)
    expect(pos(out)).toEqual({ a: [0, 0, 4, 5], b: [0, 5, 4, 3] })
  })

  it("respects the minimum size and the right edge", () => {
    const out = resizeItem([item("a", 8, 0, 4, 3, { minW: 2, minH: 2 })], "a", 9, 1)
    expect(out[0]).toMatchObject({ w: 4, h: 2 })
    expect(resizeItem([item("a", 8, 0, 4, 3, { minW: 2, minH: 2 })], "a", 1, 3)[0].w).toBe(2)
  })
})

describe("addItem", () => {
  it("uses the first free slot, filling holes before extending downwards", () => {
    const out = addItem([item("a", 0, 0, 6, 3), item("b", 0, 3, 12, 3)], item("n", 0, 0, 6, 3))
    expect(out.find((i) => i.id === "n")).toMatchObject({ x: 6, y: 0 })
    const full = addItem([item("a", 0, 0, 12, 3)], item("n", 0, 0, 4, 2))
    expect(full.find((i) => i.id === "n")).toMatchObject({ x: 0, y: 3 })
  })
})

describe("flow and order", () => {
  it("lays items out left to right in the given order: a later item never backfills a gap before an earlier one", () => {
    const out = flow([item("a", 0, 0, 8, 2), item("b", 0, 0, 6, 3), item("c", 0, 0, 4, 2)])
    expect(pos(out)).toEqual({ a: [0, 0, 8, 2], b: [0, 2, 6, 3], c: [6, 2, 4, 2] })
    const reading = (items: GridItem[]) => [...items].sort((p, q) => p.y - q.y || p.x - q.x).map((i) => i.id)
    expect(reading(flow([item("a", 0, 0, 8, 3), item("b", 0, 3, 6, 3), item("c", 8, 0, 4, 3)]))).toEqual(["a", "b", "c"])
    expect(reading(flow([item("a", 0, 0, 8, 3), item("c", 8, 0, 4, 3), item("b", 0, 3, 6, 3)]))).toEqual(["a", "c", "b"])
  })

  it("swaps two neighbours in reading order", () => {
    const items = [item("a", 0, 0, 12, 2), item("b", 0, 2, 12, 2), item("c", 0, 4, 12, 2)]
    expect(swapOrder(items, "b", -1).map((i) => i.id)).toEqual(["b", "a", "c"])
    expect(swapOrder(items, "a", -1).map((i) => i.id)).toEqual(["a", "b", "c"])
  })

  it("knows how tall a layout is", () => {
    expect(bottomOf([item("a", 0, 0, 3, 3), item("b", 3, 2, 3, 6)])).toBe(8)
    expect(bottomOf([])).toBe(0)
  })
})

describe("snapDelta", () => {
  it("converts a pointer delta to whole cells", () => {
    expect(snapDelta(100, 80, 20)).toBe(1)
    expect(snapDelta(-210, 80, 20)).toBe(-2)
    expect(snapDelta(30, 80, 20)).toBe(0)
  })
})
