import { describe, expect, it } from "vitest"
import { nextRow, rowKeyAction } from "./row-nav"

describe("nextRow", () => {
  it("steps one row and stops at the ends", () => {
    expect(nextRow("ArrowDown", 2, 10, 8)).toBe(3)
    expect(nextRow("ArrowUp", 2, 10, 8)).toBe(1)
    expect(nextRow("ArrowUp", 0, 10, 8)).toBe(0)
    expect(nextRow("ArrowDown", 9, 10, 8)).toBe(9)
  })

  it("jumps a page less one row of overlap", () => {
    expect(nextRow("PageDown", 0, 100, 10)).toBe(9)
    expect(nextRow("PageUp", 50, 100, 10)).toBe(41)
    expect(nextRow("PageDown", 95, 100, 10)).toBe(99)
  })

  it("goes to the first and last row", () => {
    expect(nextRow("Home", 40, 100, 10)).toBe(0)
    expect(nextRow("End", 40, 100, 10)).toBe(99)
  })

  it("has nowhere to go in an empty list", () => {
    expect(nextRow("ArrowDown", 0, 0, 10)).toBe(-1)
  })
})

describe("rowKeyAction", () => {
  const key = (k: string, mods: { ctrlKey?: boolean; metaKey?: boolean } = {}) => ({ key: k, ctrlKey: false, metaKey: false, ...mods })

  it("selects everything on Ctrl/Cmd+A from anywhere in the row", () => {
    expect(rowKeyAction(key("a", { ctrlKey: true }), false)).toBe("select-all")
    expect(rowKeyAction(key("A", { metaKey: true }), true)).toBe("select-all")
  })

  it("moves on navigation keys even from a button inside the row", () => {
    expect(rowKeyAction(key("ArrowDown"), false)).toBe("move")
  })

  it("opens and toggles only when the row itself has focus", () => {
    expect(rowKeyAction(key("Enter"), true)).toBe("open")
    expect(rowKeyAction(key(" "), true)).toBe("toggle")
    expect(rowKeyAction(key("Enter"), false)).toBeNull()
    expect(rowKeyAction(key("x"), true)).toBeNull()
  })
})
