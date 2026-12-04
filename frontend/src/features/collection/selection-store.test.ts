import { describe, expect, it, vi } from "vitest"
import { createSelectionStore } from "./selection-store"

const ids = ["a", "b", "c", "d", "e"]

function setup() {
  const store = createSelectionStore()
  store.setOrder(ids)
  return store
}

describe("selection store", () => {
  it("starts inactive and empty", () => {
    const s = createSelectionStore().getState()
    expect(s.active).toBe(false)
    expect(s.selected.size).toBe(0)
  })

  it("toggling an item turns selection mode on", () => {
    const store = setup()
    store.toggle("b")
    expect(store.getState().active).toBe(true)
    expect([...store.getState().selected]).toEqual(["b"])
    store.toggle("b")
    expect(store.getState().selected.size).toBe(0)
  })

  it("shift-select extends from the anchor across the ordered list", () => {
    const store = setup()
    store.toggle("b")
    store.toggle("d", { range: true })
    expect([...store.getState().selected].sort()).toEqual(["b", "c", "d"])
  })

  it("range select works backwards", () => {
    const store = setup()
    store.toggle("d")
    store.toggle("b", { range: true })
    expect([...store.getState().selected].sort()).toEqual(["b", "c", "d"])
  })

  it("range without an anchor behaves like a plain toggle", () => {
    const store = setup()
    store.toggle("c", { range: true })
    expect([...store.getState().selected]).toEqual(["c"])
  })

  it("select all covers the loaded order; clear empties and leaves the mode", () => {
    const store = setup()
    store.selectAll()
    expect(store.getState().selected.size).toBe(5)
    store.clear()
    expect(store.getState().selected.size).toBe(0)
    expect(store.getState().active).toBe(false)
  })

  it("drops selected ids that are no longer in the loaded list", () => {
    const store = setup()
    store.selectAll()
    store.setOrder(["a", "b"])
    expect([...store.getState().selected].sort()).toEqual(["a", "b"])
  })

  it("select matching chooses the whole result, and loading more pages keeps it", () => {
    const store = setup()
    store.setScope("tag=x")
    store.selectMatching(["a", "b", "c", "d", "e", "f", "g"], "tag=x")
    expect(store.getState().selected.size).toBe(7)
    store.setOrder([...ids, "f"])
    expect(store.getState().selected.size).toBe(7)
    store.toggle("g")
    expect(store.getState().selected.has("g")).toBe(false)
  })

  it("ignores a whole result that arrives for filters already left", () => {
    const store = setup()
    store.setScope("tag=x")
    store.setScope("tag=y")
    store.selectMatching(["a", "b", "z"], "tag=x")
    expect(store.getState().selected.size).toBe(0)
  })

  it("a new scope forgets the unloaded part of the whole result but keeps what is still loaded", () => {
    const store = setup()
    store.setScope("tag=x")
    store.selectMatching(["a", "b", "z"], "tag=x")
    store.setScope("tag=y")
    expect([...store.getState().selected].sort()).toEqual(["a", "b"])
    store.setOrder(["b"])
    expect([...store.getState().selected]).toEqual(["b"])
  })

  it("clear forgets the whole result too", () => {
    const store = setup()
    store.selectMatching(["a", "z"], "")
    store.clear()
    store.setOrder(["a", "z"])
    expect(store.getState().selected.size).toBe(0)
    expect(store.getState().matching).toBeNull()
  })

  it("setActive(false) clears; setActive(true) keeps empty selection", () => {
    const store = setup()
    store.setActive(true)
    expect(store.getState().active).toBe(true)
    store.toggle("a")
    store.setActive(false)
    expect(store.getState().selected.size).toBe(0)
  })

  it("notifies subscribers with referentially new state only on change", () => {
    const store = setup()
    const spy = vi.fn()
    const off = store.subscribe(spy)
    store.toggle("a")
    store.setOrder(ids) // same order: no change
    expect(spy).toHaveBeenCalledTimes(1)
    off()
    store.toggle("b")
    expect(spy).toHaveBeenCalledTimes(1)
  })
})
