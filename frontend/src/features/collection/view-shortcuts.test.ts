import { describe, expect, it } from "vitest"
import { isTypingTarget, viewForKey } from "./view-shortcuts"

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

describe("isTypingTarget", () => {
  const el = (html: string) => {
    const host = document.createElement("div")
    host.innerHTML = html
    return host.firstElementChild
  }

  it("is true for text fields and editable content", () => {
    expect(isTypingTarget(el("<input type='text'>"))).toBe(true)
    expect(isTypingTarget(el("<input type='search'>"))).toBe(true)
    expect(isTypingTarget(el("<textarea></textarea>"))).toBe(true)
    expect(isTypingTarget(el("<select></select>"))).toBe(true)
    expect(isTypingTarget(el("<div contenteditable='true'></div>"))).toBe(true)
  })

  it("is false for buttons, checkboxes and the page itself", () => {
    expect(isTypingTarget(el("<button></button>"))).toBe(false)
    expect(isTypingTarget(el("<input type='checkbox'>"))).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})
