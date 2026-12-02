import { describe, expect, it } from "vitest"
import { parseInline, parseMarkdown, safeHref } from "./markdown-lite"

describe("parseInline", () => {
  it("handles bold, italic, code and links", () => {
    expect(parseInline("a **b** *c* `d` [e](/x)")).toEqual([
      { kind: "text", text: "a " },
      { kind: "strong", text: "b" },
      { kind: "text", text: " " },
      { kind: "em", text: "c" },
      { kind: "text", text: " " },
      { kind: "code", text: "d" },
      { kind: "text", text: " " },
      { kind: "link", text: "e", href: "/x" },
    ])
  })
  it("refuses javascript: and protocol-relative links", () => {
    expect(safeHref("javascript:alert(1)")).toBe(false)
    expect(safeHref("//evil.test")).toBe(false)
    expect(parseInline("[x](javascript:alert)")).toEqual([{ kind: "text", text: "[x](javascript:alert)" }])
  })
})

describe("parseMarkdown", () => {
  it("builds headings, paragraphs and lists", () => {
    const blocks = parseMarkdown("# Title\nline one\nline two\n\n- a\n- b\nafter")
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "paragraph", "list", "paragraph"])
    expect(blocks[2]).toMatchObject({ kind: "list", items: [[{ text: "a" }], [{ text: "b" }]] })
  })
  it("returns nothing for blank input", () => expect(parseMarkdown("  \n ")).toEqual([]))
})
