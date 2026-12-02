import { describe, expect, it } from "vitest"
import { cleanCss, cleanDeclarations, resolveInBook, resolveMarkers, sanitizeChapter, splitDeclarations } from "./epub-html"

const parse = (xhtml: string) => new DOMParser().parseFromString(xhtml, "application/xhtml+xml").documentElement
const chapter = (body: string, head = "") => parse(`<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title>${head}</head><body>${body}</body></html>`)

describe("resolveInBook", () => {
  it("resolves relative paths against the chapter", () => {
    expect(resolveInBook("../img/a%20b.png", "/OEBPS/text/ch1.xhtml")).toBe("/OEBPS/img/a b.png")
    expect(resolveInBook("ch2.xhtml#x", "/OEBPS/ch1.xhtml")).toBe("/OEBPS/ch2.xhtml")
    expect(resolveInBook("#top", "/OEBPS/ch1.xhtml")).toBe("/OEBPS/ch1.xhtml")
  })
  it("refuses anything with a scheme", () => {
    expect(resolveInBook("https://x.test/a.png", "/a.xhtml")).toBeNull()
    expect(resolveInBook("javascript:alert(1)", "/a.xhtml")).toBeNull()
    expect(resolveInBook("//evil.test/a.png", "/a.xhtml")).toBeNull()
  })
})

describe("splitDeclarations", () => {
  it("does not split inside url() or quotes", () => {
    expect(splitDeclarations('a:b; c:url(data:image/png;base64,AA); d:"x;y"')).toEqual(["a:b", "c:url(data:image/png;base64,AA)", 'd:"x;y"'])
  })
})

describe("cleanDeclarations", () => {
  it("drops what the reader owns and keeps the rest", () => {
    expect(cleanDeclarations("font-family:Comic Sans;color:red;text-align:center;font-weight:bold;width:900px")).toBe("text-align:center;font-weight:bold")
  })
  it("drops dangerous values", () => {
    expect(cleanDeclarations("margin:expression(alert(1));text-indent:1em")).toBe("text-indent:1em")
  })
})

describe("cleanCss", () => {
  it("removes typography and font faces, keeps structure", () => {
    const css = `@import url(x.css); @font-face{font-family:F;src:url(f.woff)} body{margin:0;font-family:F} p.note{font-style:italic;color:#333;margin-left:2em} @media print{h1{page-break-before:always}}`
    const out = cleanCss(css)
    expect(out).toContain("p.note{font-style:italic;margin-left:2em}")
    expect(out).toContain("@media print{h1{page-break-before:always}}")
    expect(out).not.toMatch(/font-face|@import|font-family|color/)
  })
  it("maps body selectors onto the flow box", () => {
    expect(cleanCss("body p{text-indent:1em} html body h1{text-align:center}")).toBe(".ep-flow p{text-indent:1em}.ep-flow h1{text-align:center}")
  })
  it("rewrites url() through the mapper", () => {
    expect(cleanCss("li{list-style-image:url(a.png)}", () => "blob:1")).toBe('li{list-style-image:url("blob:1")}')
  })
})

describe("sanitizeChapter", () => {
  it("strips active content and event handlers", () => {
    const out = sanitizeChapter(chapter(`<p onclick="x()">Hi<script>alert(1)</script></p><iframe src="a"/><form><input/></form>`), "/c.xhtml")
    expect(out.html).toBe("<p>Hi</p>")
  })
  it("marks images as resources and collects them", () => {
    const out = sanitizeChapter(chapter(`<img src="../img/a b.png" alt="x"/>`), "/OEBPS/text/c.xhtml")
    expect(out.assets).toEqual(["/OEBPS/img/a b.png"])
    expect(out.html).toContain('src="epubres:/OEBPS/img/a%20b.png"')
  })
  it("removes remote images and srcset", () => {
    const out = sanitizeChapter(chapter(`<img src="https://tracker.test/p.gif" srcset="a 1x"/>`), "/c.xhtml")
    expect(out.html).not.toContain("tracker")
    expect(out.html).not.toContain("srcset")
  })
  it("turns internal links into data attributes and keeps external ones safe", () => {
    const out = sanitizeChapter(chapter(`<a href="ch2.xhtml#n1">in</a><a href="https://x.test">out</a><a href="javascript:alert(1)">bad</a>`), "/OEBPS/ch1.xhtml")
    expect(out.html).toContain('data-ep-path="/OEBPS/ch2.xhtml"')
    expect(out.html).toContain('data-ep-frag="n1"')
    expect(out.html).toContain('target="_blank"')
    expect(out.html).not.toContain("javascript")
  })
  it("collects styles and stylesheets and cleans inline style", () => {
    const out = sanitizeChapter(chapter(`<p style="color:red;text-align:center">x</p>`, `<style>p{margin:0}</style><link rel="stylesheet" href="css/a.css"/>`), "/OEBPS/c.xhtml")
    expect(out.styles).toEqual(["p{margin:0}"])
    expect(out.stylesheets).toEqual(["/OEBPS/css/a.css"])
    expect(out.html).toContain('style="text-align:center"')
  })
  it("produces searchable text and does not mutate the source", () => {
    const root = chapter(`<h1>Title</h1><p>Some   text</p>`)
    const out = sanitizeChapter(root, "/c.xhtml")
    expect(out.text).toBe("Title Some text")
    expect(root.querySelector("h1")?.textContent).toBe("Title")
  })
})

describe("resolveMarkers", () => {
  it("swaps markers for blob urls and drops unknown ones", () => {
    const urls = new Map([["/a b.png", "blob:1"]])
    expect(resolveMarkers('<img src="epubres:/a%20b.png"><img src="epubres:/zzz.png">', urls)).toBe('<img src="blob:1"><img src="">')
  })
})
