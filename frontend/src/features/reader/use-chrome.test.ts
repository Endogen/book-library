import { describe, expect, it } from "vitest"
import { actionForKey } from "./use-chrome"

const key = (k: string, mods: Partial<{ shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => ({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods })

describe("actionForKey", () => {
  it("maps arrows, page keys and space to turning", () => {
    expect(actionForKey(key("ArrowRight"))).toBe("next")
    expect(actionForKey(key("PageDown"))).toBe("next")
    expect(actionForKey(key(" "))).toBe("next")
    expect(actionForKey(key(" ", { shiftKey: true }))).toBe("previous")
    expect(actionForKey(key("ArrowLeft"))).toBe("previous")
  })
  it("maps tools", () => {
    expect(actionForKey(key("t"))).toBe("contents")
    expect(actionForKey(key("/"))).toBe("search")
    expect(actionForKey(key("b"))).toBe("bookmark")
    expect(actionForKey(key("f"))).toBe("fullscreen")
    expect(actionForKey(key("+"))).toBe("bigger")
    expect(actionForKey(key("-"))).toBe("smaller")
    expect(actionForKey(key("Escape"))).toBe("close")
  })
  it("leaves browser shortcuts alone", () => {
    expect(actionForKey(key("f", { ctrlKey: true }))).toBeNull()
    expect(actionForKey(key("t", { metaKey: true }))).toBeNull()
    expect(actionForKey(key("ArrowRight", { altKey: true }))).toBeNull()
    expect(actionForKey(key("x"))).toBeNull()
  })
})
