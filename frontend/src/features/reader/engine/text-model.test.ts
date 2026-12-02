import { describe, expect, it } from "vitest"
import { escapeHtml, fragmentHtml, highlightPattern, looksLikeHeading, parseMarkdown, parsePlainText, textHeadings, tokensOf, unitOffsets, type Block } from "./text-model"

const texts = (b: Block) => b.tokens.map((t) => t.text).join(" ")

describe("tokensOf", () => {
  it("splits words, tracks spaces and applies emphasis", () => {
    const t = tokensOf("a **bold** and *slanted*, `code`")
    expect(t.map((x) => x.text)).toEqual(["a", "bold", "and", "slanted", ",", "code"])
    expect(t.find((x) => x.text === "bold")).toMatchObject({ strong: true, sp: true })
    expect(t.find((x) => x.text === "slanted")).toMatchObject({ em: true })
    expect(t.find((x) => x.text === ",")?.sp).toBe(false)
    expect(t.find((x) => x.text === "code")?.code).toBe(true)
  })
  it("keeps unmatched markers and snake_case literal", () => {
    expect(texts({ kind: "p", tokens: tokensOf("2 * 3 and snake_case_name") })).toBe("2 * 3 and snake_case_name")
  })
  it("only allows http(s) and mailto links", () => {
    const [ok] = tokensOf("[site](https://example.com)")
    expect(ok.href).toBe("https://example.com")
    const [bad] = tokensOf("[x](javascript:alert(1))")
    expect(bad.href).toBeUndefined()
  })
})

describe("parseMarkdown", () => {
  const md = ["# Title", "", "First line", "continues here.", "", "> quoted", "> text", "", "- one", "- two", "1. three", "", "```", "let  x = 1", "```", "", "---", "", "## Chapter"].join("\n")
  const blocks = parseMarkdown(md)
  it("recognises the block types", () => {
    expect(blocks.map((b) => b.kind)).toEqual(["h1", "p", "quote", "li", "li", "li", "pre", "hr", "h2"])
  })
  it("reflows paragraphs and keeps list markers and code verbatim", () => {
    expect(texts(blocks[1])).toBe("First line continues here.")
    expect(blocks[3].marker).toBe("•")
    expect(blocks[5].marker).toBe("1.")
    expect(blocks[6].tokens.every((t) => t.code)).toBe(true)
  })
  it("derives a heading list", () => {
    expect(textHeadings(blocks)).toEqual([
      { label: "Title", block: 0, level: 0 },
      { label: "Chapter", block: 8, level: 1 },
    ])
  })
})

describe("parsePlainText", () => {
  const src = "My Book\nby Someone\n\nCHAPTER 1\n\nFirst para\nhard wrapped.\n\nRoses are red\nViolets are blue\n\nIt was a dark night."
  const blocks = parsePlainText(src)
  it("finds title, headings, verse and prose", () => {
    expect(blocks.map((b) => b.kind)).toEqual(["title", "h2", "p", "pre", "p"])
    expect(texts(blocks[2])).toBe("First para hard wrapped.")
    expect(blocks[3].tokens.some((t) => t.br)).toBe(true)
  })
  it("detects chapter-like headings", () => {
    expect(looksLikeHeading("CHAPTER XII")).toBe(true)
    expect(looksLikeHeading("Prologue")).toBe(true)
    expect(looksLikeHeading("IV.")).toBe(true)
    expect(looksLikeHeading("It was a dark night.")).toBe(false)
    expect(looksLikeHeading("a\nb")).toBe(false)
  })
})

describe("fragmentHtml (no raw HTML ever reaches the page)", () => {
  it("escapes markup in the source text", () => {
    const [b] = parseMarkdown("<script>alert(1)</script> & <img src=x onerror=alert(1)>")
    const html = fragmentHtml(b, 0, b.tokens.length)
    expect(html).not.toContain("<script")
    expect(html).not.toContain("<img")
    expect(html).toContain("&lt;script&gt;")
    expect(html).toContain("&amp;")
  })
  it("never emits javascript: links and escapes attributes", () => {
    const [b] = parseMarkdown('[a](javascript:alert(1)) [b](https://x.test/?q="1")')
    const html = fragmentHtml(b, 0, b.tokens.length)
    expect(html).not.toContain("javascript:")
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).not.toContain('"1"')
  })
  it("marks split paragraphs and highlights matches without breaking entities", () => {
    const [b] = parseMarkdown("fish & chips and more amp")
    const re = highlightPattern("amp")
    const html = fragmentHtml(b, 1, 3, re)
    expect(html).toContain("rd-cont")
    expect(html).toContain("rd-open")
    expect(fragmentHtml(b, 0, b.tokens.length, re)).toContain("<mark>amp</mark>")
    expect(fragmentHtml(b, 0, b.tokens.length, re)).toContain("&amp;")
    expect(escapeHtml(`<'"&>`)).toBe("&lt;&#39;&quot;&amp;&gt;")
  })
  it("draws the list marker only on the first fragment", () => {
    const [li] = parseMarkdown("- alpha beta gamma")
    expect(fragmentHtml(li, 0, 2)).toContain("rd-mark")
    expect(fragmentHtml(li, 2, 3)).not.toContain("rd-mark")
  })
})

describe("unitOffsets", () => {
  it("accumulates token counts, counting a rule as one unit", () => {
    const blocks = parseMarkdown("a b c\n\n---\n\nd e")
    expect(unitOffsets(blocks)).toEqual([0, 3, 4])
  })
})
