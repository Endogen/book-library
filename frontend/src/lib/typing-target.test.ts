import { describe, expect, it } from "vitest"
import { isTypingTarget } from "./typing-target"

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

  it("is true inside a Select: its trigger and its open list type-ahead, so single keys are theirs", () => {
    expect(isTypingTarget(el("<button role='combobox'></button>"))).toBe(true)
    expect(isTypingTarget(el("<div role='listbox'></div>"))).toBe(true)
    const list = el("<div role='listbox'><div role='option'><span>Paperback</span></div></div>")
    expect(isTypingTarget(list?.querySelector("span") ?? null)).toBe(true)
  })

  it("is false for buttons, checkboxes and the page itself", () => {
    expect(isTypingTarget(el("<button></button>"))).toBe(false)
    expect(isTypingTarget(el("<input type='checkbox'>"))).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})
