import { describe, expect, it } from "vitest"
import { highlightTextNodes } from "./epub-dom"

describe("highlightTextNodes", () => {
  it("wraps matches, case-insensitively, without touching markup", () => {
    const root = document.createElement("div")
    root.innerHTML = '<p>The <b>quiet</b> hours, quiet</p><a href="#x">QUIET?</a>'
    expect(highlightTextNodes(root, "quiet")).toBe(3)
    expect(root.querySelectorAll("mark.ep-hit")).toHaveLength(3)
    expect(root.textContent).toBe("The quiet hours, quietQUIET?")
    expect(root.querySelector("a")?.getAttribute("href")).toBe("#x")
  })
  it("treats the query literally", () => {
    const root = document.createElement("div")
    root.textContent = "a.b (c) a+b"
    expect(highlightTextNodes(root, "(c)")).toBe(1)
    expect(highlightTextNodes(root, ".*")).toBe(0)
  })
})
