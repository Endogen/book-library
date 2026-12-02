import { beforeEach, describe, expect, it } from "vitest"
import {
  EXPORT_HANDOFF_KEY,
  MAX_EXPORT_IDS,
  consumeHandoff,
  mergeSelection,
  parseIdsParam,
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

  it("round-trips once: consuming clears the stash", () => {
    stashHandoff([item("a"), item("b")])
    expect(consumeHandoff().map((i) => i.id)).toEqual(["a", "b"])
    expect(window.sessionStorage.getItem(EXPORT_HANDOFF_KEY)).toBeNull()
    expect(consumeHandoff()).toEqual([])
  })

  it("ignores a corrupted stash instead of throwing", () => {
    window.sessionStorage.setItem(EXPORT_HANDOFF_KEY, "{not json")
    expect(consumeHandoff()).toEqual([])
  })

  it("ignores entries with the wrong shape", () => {
    window.sessionStorage.setItem(EXPORT_HANDOFF_KEY, JSON.stringify([{ id: 5 }, item("ok")]))
    expect(consumeHandoff().map((i) => i.id)).toEqual(["ok"])
  })
})
