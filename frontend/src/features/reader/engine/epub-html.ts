/**
 * Turns the parsed XHTML of an EPUB chapter into markup that is safe to put in the page and
 * that obeys the reader's typography: scripts and active content are removed, styles lose the
 * properties the reader owns (font, size, colour, spacing), and every resource or link is rewritten.
 * Resources are marked as `epubres:<encoded archive path>` and resolved to blob URLs afterwards.
 */

const REMOVE = "script,iframe,frame,frameset,object,embed,applet,form,input,button,select,textarea,meta,base,noscript,audio,video,source,track,canvas,template,portal"
export const RES_PREFIX = "epubres:"

/** CSS properties the reader decides, whatever the book says. */
const OWNED = new Set([
  "font",
  "font-family",
  "font-size",
  "font-size-adjust",
  "line-height",
  "color",
  "background",
  "background-color",
  "background-image",
  "letter-spacing",
  "word-spacing",
  "position",
  "inset",
  "top",
  "left",
  "right",
  "bottom",
  "z-index",
  "columns",
  "column-count",
  "column-width",
  "column-gap",
  "overflow",
  "overflow-x",
  "overflow-y",
  "animation",
  "transition",
  "transform",
  "opacity",
  "visibility",
  "max-height",
  "min-height",
  "height",
  "max-width",
  "min-width",
  "width",
  "-webkit-text-fill-color",
  "-webkit-text-size-adjust",
  "writing-mode",
  "direction",
])

interface Scan {
  depth: number
  quote: string
}

/** Feeds one character to the scanner; true when it is a top-level `;`. */
function isSeparator(scan: Scan, ch: string): boolean {
  if (scan.quote) {
    if (ch === scan.quote) scan.quote = ""
    return false
  }
  if (ch === '"' || ch === "'") scan.quote = ch
  else if (ch === "(") scan.depth++
  else if (ch === ")") scan.depth = Math.max(0, scan.depth - 1)
  else return ch === ";" && scan.depth === 0
  return false
}

/** Splits `a:b;c:url(x;y)` on top-level semicolons only. */
export function splitDeclarations(block: string): string[] {
  const out: string[] = []
  const scan: Scan = { depth: 0, quote: "" }
  let cur = ""
  for (const ch of block) {
    if (isSeparator(scan, ch)) {
      if (cur.trim()) out.push(cur.trim())
      cur = ""
    } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

/** Keeps the declarations the book may decide (alignment, margins, weight, italics...). */
export function cleanDeclarations(block: string, mapUrl: (url: string) => string = () => ""): string {
  return splitDeclarations(block)
    .filter((d) => {
      const i = d.indexOf(":")
      if (i < 1) return false
      const name = d.slice(0, i).trim().toLowerCase()
      return !OWNED.has(name) && !name.startsWith("--") && !/expression\s*\(|javascript:|behavior\s*:/i.test(d)
    })
    .map((d) => d.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (_m, _q, u: string) => `url("${mapUrl(u)}")`))
    .join(";")
}

const AT_WITH_RULES = /^@(media|supports|layer)\b/i

function rewriteSelector(selector: string): string | null {
  const s = selector.trim()
  if (!s || /^:root$/i.test(s)) return null
  const out = s.replace(/^html\b(?![\w-])/i, "").trim().replace(/^body(?![\w-])/i, ".ep-flow").trim() || ".ep-flow"
  if (out === ".ep-flow") return null // the flow box belongs to the reader
  return /^[>+~]/.test(out) ? `.ep-flow ${out}` : out
}

function cleanRule(prelude: string, body: string, mapUrl: (url: string) => string): string {
  const selectors = prelude.split(",").map(rewriteSelector).filter((s): s is string => s !== null)
  const declarations = cleanDeclarations(body, mapUrl)
  return selectors.length && declarations ? `${selectors.join(",")}{${declarations}}` : ""
}

/** Finds the `}` that closes the block opened just before `from`. */
function matchingBrace(css: string, from: number): number {
  let depth = 1
  for (let i = from; i < css.length; i++) {
    if (css[i] === "{") depth++
    else if (css[i] === "}" && --depth === 0) return i
  }
  return css.length
}

/** Stylesheet of a chapter reduced to what the reader allows. `@font-face`, `@import` and friends are dropped. */
export function cleanCss(css: string, mapUrl: (url: string) => string = () => ""): string {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "")
  let out = ""
  let i = 0
  while (i < src.length) {
    const open = src.indexOf("{", i)
    const semi = src.indexOf(";", i)
    if (open === -1) break
    if (semi !== -1 && semi < open) {
      i = semi + 1 // @import, @charset, @namespace
      continue
    }
    const prelude = src.slice(i, open).trim()
    const end = matchingBrace(src, open + 1)
    const body = src.slice(open + 1, end)
    if (prelude.startsWith("@")) {
      if (AT_WITH_RULES.test(prelude)) {
        const inner = cleanCss(body, mapUrl)
        if (inner) out += `${prelude}{${inner}}`
      }
    } else out += cleanRule(prelude, body, mapUrl)
    i = end + 1
  }
  return out
}

export interface CleanChapter {
  /** Body markup, safe for innerHTML. Resources appear as `epubres:` markers. */
  html: string
  /** Raw CSS from <style> elements. */
  styles: string[]
  /** Archive paths of linked stylesheets. */
  stylesheets: string[]
  /** Archive paths of images referenced by the markup. */
  assets: string[]
  /** Plain text, for searching. */
  text: string
}

/** Archive path of `href` seen from `base` (both rooted at "/"), or null when it points outside the book. */
export function resolveInBook(href: string, base: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//")) return null
  const clean = href.split("#")[0].split("?")[0]
  if (!clean) return base
  try {
    return decodeURI(new URL(clean, `http://book${base.startsWith("/") ? "" : "/"}${base}`).pathname)
  } catch {
    return null
  }
}

export const resMarker = (path: string): string => `${RES_PREFIX}${encodeURI(path)}`

const SAFE_EXTERNAL = /^(https?:|mailto:)/i

function rewriteLink(a: Element, base: string): void {
  const href = a.getAttribute("href")
  a.removeAttribute("href")
  a.removeAttribute("xlink:href")
  if (href === null) return
  if (SAFE_EXTERNAL.test(href)) {
    a.setAttribute("href", href)
    a.setAttribute("target", "_blank")
    a.setAttribute("rel", "noopener noreferrer")
    return
  }
  const [file, frag] = href.split("#")
  const path = resolveInBook(file === "" ? "" : file, base)
  if (path === null) return // javascript:, data:, other schemes
  a.setAttribute("data-ep-path", path)
  if (frag) a.setAttribute("data-ep-frag", decodeURIComponent(frag))
}

function rewriteSources(el: Element, base: string, assets: Set<string>): void {
  for (const attr of ["src", "href", "xlink:href"]) {
    const value = el.getAttribute(attr)
    if (value === null) continue
    el.removeAttribute(attr)
    if (/^data:image\/(png|jpe?g|gif|webp|avif)/i.test(value)) {
      el.setAttribute(attr, value)
      continue
    }
    const path = resolveInBook(value, base)
    if (path === null) continue
    assets.add(path)
    el.setAttribute(attr === "xlink:href" ? "href" : attr, resMarker(path))
  }
}

function scrub(el: Element, base: string, assets: Set<string>): void {
  for (const attr of [...el.attributes]) {
    const name = attr.name.toLowerCase()
    if (name.startsWith("on") || name === "srcset" || name === "poster" || name === "formaction" || name === "contenteditable") el.removeAttribute(attr.name)
    else if (name === "style") {
      const cleaned = cleanDeclarations(attr.value, () => "")
      if (cleaned) el.setAttribute("style", cleaned)
      else el.removeAttribute("style")
    }
  }
  if (el.tagName.toLowerCase() === "a") rewriteLink(el, base)
  else rewriteSources(el, base, assets)
}

/**
 * `root` is the documentElement of a parsed chapter; `base` its archive path ("/OEBPS/ch1.xhtml").
 * Nothing in `root` is modified: the content is imported into an inert document first.
 */
export function sanitizeChapter(root: Element, base: string): CleanChapter {
  const doc = document.implementation.createHTMLDocument("")
  const body = root.querySelector("body")
  const source = body ?? root
  const holder = doc.createElement("div")
  for (const child of [...source.childNodes]) holder.appendChild(doc.importNode(child, true))

  const styles: string[] = []
  const stylesheets: string[] = []
  const take = (el: Element) => {
    if (el.tagName.toLowerCase() === "style") styles.push(el.textContent ?? "")
    else if (/stylesheet/i.test(el.getAttribute("rel") ?? "")) {
      const path = resolveInBook(el.getAttribute("href") ?? "", base)
      if (path) stylesheets.push(path)
    }
  }
  root.querySelectorAll("head style, head link, body style, body link").forEach(take)
  holder.querySelectorAll("style, link").forEach((el) => el.remove())

  holder.querySelectorAll(REMOVE).forEach((el) => el.remove())
  const assets = new Set<string>()
  holder.querySelectorAll("*").forEach((el) => scrub(el, base, assets))
  holder.querySelectorAll("svg").forEach((svg) => svg.querySelectorAll("use, foreignObject, animate, set").forEach((x) => x.remove()))
  const html = holder.innerHTML
  holder.querySelectorAll("p,div,h1,h2,h3,h4,h5,h6,li,tr,blockquote,br,section,figcaption").forEach((el) => el.after(" "))
  return { html, styles, stylesheets, assets: [...assets], text: (holder.textContent ?? "").replace(/\s+/g, " ").trim() }
}

/** Replaces `epubres:` markers by the URLs in `urls`; unknown resources become empty. */
export function resolveMarkers(html: string, urls: ReadonlyMap<string, string>): string {
  return html.replace(/epubres:([^"')\s<>]+)/g, (_m, enc: string) => {
    try {
      return urls.get(decodeURI(enc)) ?? ""
    } catch {
      return ""
    }
  })
}
