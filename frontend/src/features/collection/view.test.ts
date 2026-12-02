import { describe, expect, it } from "vitest"
import { readStoredView, resolveView, storeView, withView } from "./view"

describe("resolveView", () => {
  it("prefers a valid URL param", () => {
    expect(resolveView("shelf", "list")).toBe("shelf")
  })
  it("falls back to the remembered view, then the default", () => {
    expect(resolveView(null, "list")).toBe("list")
    expect(resolveView("bogus", null)).toBe("library")
    expect(resolveView(undefined, null, "shelf")).toBe("shelf")
  })
})

describe("stored view", () => {
  it("round-trips through localStorage and ignores junk", () => {
    expect(readStoredView()).toBeNull()
    storeView("shelf")
    expect(readStoredView()).toBe("shelf")
    window.localStorage.setItem("codex.view", "nonsense")
    expect(readStoredView()).toBeNull()
  })
})

describe("withView", () => {
  it("keeps filters and the open book while switching view", () => {
    const next = withView(new URLSearchParams("tag=a&book=7&view=list"), "shelf")
    expect(next.get("view")).toBe("shelf")
    expect(next.get("tag")).toBe("a")
    expect(next.get("book")).toBe("7")
  })
})
