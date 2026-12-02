import { describe, expect, it } from "vitest"
import { DEFAULT_PREFS } from "./engine/prefs"
import { bookmarksOnPage, parseAnchor, parseBookmarks, parsePosition, readerStore, toggleBookmark, type Anchor } from "./storage"

describe("parseAnchor", () => {
  it("accepts the three anchor shapes and clamps fractions", () => {
    expect(parseAnchor({ k: "u", u: 12.7 })).toEqual({ k: "u", u: 12 })
    expect(parseAnchor({ k: "p", p: 3 })).toEqual({ k: "p", p: 3 })
    expect(parseAnchor({ k: "c", c: 2, f: 4 })).toEqual({ k: "c", c: 2, f: 1 })
  })
  it("rejects garbage", () => {
    for (const bad of [null, "x", 3, {}, { k: "u" }, { k: "u", u: -1 }, { k: "c", c: 1 }, { k: "z", u: 1 }, { k: "p", p: NaN }]) expect(parseAnchor(bad)).toBeNull()
  })
})

describe("readerStore", () => {
  it("round-trips a position and survives corrupt storage", () => {
    readerStore.savePosition("f1", { anchor: { k: "u", u: 40 }, at: 5 })
    expect(readerStore.loadPosition("f1")).toEqual({ anchor: { k: "u", u: 40 }, at: 5 })
    window.localStorage.setItem("codex.reader.v1.pos.f2", "{not json")
    expect(readerStore.loadPosition("f2")).toBeNull()
    expect(parsePosition({ anchor: { k: "q" } })).toBeNull()
  })
  it("loads preferences with validation", () => {
    window.localStorage.setItem("codex.reader.v1.prefs", JSON.stringify({ fontSize: 24, theme: "night", family: "nope" }))
    expect(readerStore.loadPrefs(DEFAULT_PREFS)).toEqual({ ...DEFAULT_PREFS, fontSize: 24, theme: "night" })
  })
  it("remembers the last file per book", () => {
    expect(readerStore.loadLastFile("b1")).toBeNull()
    readerStore.saveLastFile("b1", "f9")
    expect(readerStore.loadLastFile("b1")).toBe("f9")
  })
})

describe("bookmarks", () => {
  const pageOf = (a: Anchor) => (a.k === "u" ? Math.floor(a.u / 100) : 0)
  it("drops malformed entries when parsing", () => {
    expect(parseBookmarks([{ id: "a", anchor: { k: "u", u: 1 }, label: "x", at: 1 }, { id: 3 }, null, { id: "b", anchor: { k: "?" } }])).toHaveLength(1)
    expect(parseBookmarks("nope")).toEqual([])
  })
  it("toggles by page, using the document's own anchor resolution", () => {
    const on = toggleBookmark([], 2, { k: "u", u: 230 }, "Chapter", pageOf, 10)
    expect(on).toHaveLength(1)
    expect(bookmarksOnPage(on, 2, pageOf)).toHaveLength(1)
    // After a re-layout the same anchor lands on page 4: the bookmark follows the text, not the page number.
    const moved = (a: Anchor) => (a.k === "u" ? Math.floor(a.u / 50) : 0)
    expect(bookmarksOnPage(on, 4, moved)).toHaveLength(1)
    expect(toggleBookmark(on, 2, { k: "u", u: 230 }, "", pageOf)).toEqual([])
  })
})
