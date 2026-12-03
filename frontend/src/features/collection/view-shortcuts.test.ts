import { describe, expect, it } from "vitest"
import { viewForKey } from "./view-shortcuts"

const key = (k: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})

describe("viewForKey", () => {
  it("maps 1, 2, 3 to list, shelf, library", () => {
    expect(viewForKey(key("1"))).toBe("list")
    expect(viewForKey(key("2"))).toBe("shelf")
    expect(viewForKey(key("3"))).toBe("library")
  })

  it("ignores other keys and any modifier (Ctrl+1 is the browser's)", () => {
    expect(viewForKey(key("4"))).toBeNull()
    expect(viewForKey(key("a"))).toBeNull()
    expect(viewForKey(key("1", { ctrlKey: true }))).toBeNull()
    expect(viewForKey(key("2", { metaKey: true }))).toBeNull()
    expect(viewForKey(key("3", { altKey: true }))).toBeNull()
  })
})
