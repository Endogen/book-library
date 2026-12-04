import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  EXPORT_HANDOFF_KEY,
  MAX_EXPORT_IDS,
  clearHandoff,
  mergeSelection,
  parseIdsParam,
  readHandoff,
  stashHandoff,
  toSelectionItem,
  type SelectionItem,
} from "./export-selection"

const item = (id: string, over: Partial<SelectionItem> = {}): SelectionItem => ({
  id,
  title: `Title ${id}`,
  authors: ["A"],
  cover_image_id: null,
  has_file: false,
  ...over,
})

describe("mergeSelection", () => {
  it("adds new items after existing ones and keeps order", () => {
    const merged = mergeSelection([item("a"), item("b")], [item("c")])
    expect(merged.map((i) => i.id)).toEqual(["a", "b", "c"])
  })

  it("never duplicates an id and prefers the freshest details", () => {
    const merged = mergeSelection([item("a", { title: "Old" })], [item("a", { title: "New" }), item("b")])
    expect(merged).toHaveLength(2)
    expect(merged.find((i) => i.id === "a")?.title).toBe("New")
  })

  it("caps the selection at what the backend accepts", () => {
    const many = Array.from({ length: MAX_EXPORT_IDS + 5 }, (_, i) => item(String(i)))
    expect(mergeSelection([], many)).toHaveLength(MAX_EXPORT_IDS)
  })
})

describe("parseIdsParam", () => {
  it("splits, trims, drops blanks and duplicates", () => {
    expect(parseIdsParam(" a, b ,,a,c ")).toEqual(["a", "b", "c"])
  })
  it("returns an empty list for null", () => {
    expect(parseIdsParam(null)).toEqual([])
  })
})

describe("toSelectionItem", () => {
  it("keeps only what the export screen shows", () => {
    const summary = { id: "x", title: "T", authors: ["Z"], cover_image_id: "c", has_file: true, tags: ["t"], page_count: 9 }
    expect(toSelectionItem(summary)).toEqual({ id: "x", title: "T", authors: ["Z"], cover_image_id: "c", has_file: true })
  })
})

describe("hand-off from the collection", () => {
  beforeEach(() => window.sessionStorage.clear())

  it("reads what was stashed without clearing it, and clearing empties it", () => {
    stashHandoff([item("a"), item("b")])
    expect(readHandoff().map((i) => i.id)).toEqual(["a", "b"])
    expect(readHandoff().map((i) => i.id)).toEqual(["a", "b"])
    clearHandoff()
    expect(window.sessionStorage.getItem(EXPORT_HANDOFF_KEY)).toBeNull()
    expect(readHandoff()).toEqual([])
  })

  it("ignores a corrupted stash instead of throwing", () => {
    window.sessionStorage.setItem(EXPORT_HANDOFF_KEY, "{not json")
    expect(readHandoff()).toEqual([])
  })

  it("round-trips thousands of books in a compact form", () => {
    const many = Array.from({ length: MAX_EXPORT_IDS }, (_, i) => item(`id-${i}`, { authors: [], has_file: i === 7, cover_image_id: i === 8 ? "cover" : null }))
    expect(stashHandoff(many)).toBe(true)
    const raw = window.sessionStorage.getItem(EXPORT_HANDOFF_KEY) ?? ""
    expect(raw).not.toContain("cover_image_id\":null")
    const back = readHandoff()
    expect(back).toHaveLength(MAX_EXPORT_IDS)
    expect(back[7]).toEqual(item("id-7", { authors: [], has_file: true }))
    expect(back[8].cover_image_id).toBe("cover")
  })

  it("says so when the storage refuses the stash", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError")
    })
    expect(stashHandoff([item("a")])).toBe(false)
    setItem.mockRestore()
  })

  it("ignores entries with the wrong shape", () => {
    window.sessionStorage.setItem(EXPORT_HANDOFF_KEY, JSON.stringify([{ id: 5 }, item("ok")]))
    expect(readHandoff().map((i) => i.id)).toEqual(["ok"])
  })
})
