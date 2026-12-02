/**
 * Text documents (TXT, Markdown) as a small block model. Source text is never injected as HTML:
 * it is parsed into blocks of word tokens and rendered back with every character escaped.
 */

export interface Token {
  text: string
  /** A space precedes this token. */
  sp: boolean
  em?: boolean
  strong?: boolean
  code?: boolean
  href?: string
  /** Hard line break before this token. */
  br?: boolean
}

export type BlockKind = "title" | "h1" | "h2" | "h3" | "p" | "quote" | "li" | "pre" | "hr"

export interface Block {
  kind: BlockKind
  tokens: Token[]
  /** List bullet or "1." shown before the first fragment. */
  marker?: string
}

export const HEADING_KINDS: ReadonlySet<BlockKind> = new Set(["h1", "h2", "h3"])
/** Blocks that are never split across pages. */
export const ATOMIC_KINDS: ReadonlySet<BlockKind> = new Set(["title", "h1", "h2", "h3", "hr"])

export const unitsOf = (block: Block): number => (block.kind === "hr" ? 1 : block.tokens.length)

/** Global unit index at which each block starts: the position anchor of a page is `starts[block] + from`. */
export function unitOffsets(blocks: readonly Block[]): number[] {
  const starts: number[] = []
  let total = 0
  for (const b of blocks) {
    starts.push(total)
    total += unitsOf(b)
  }
  return starts
}

/* ------------------------------------------------------------------ inline */

interface Run {
  text: string
  em?: boolean
  strong?: boolean
  code?: boolean
  href?: string
}
interface Style {
  em?: boolean
  strong?: boolean
  href?: string
}

const SAFE_HREF = /^(https?:\/\/|mailto:)/i
const ESCAPABLE = "\\`*_[]()#>"
const isWord = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch)

interface Scan {
  /** Characters consumed from the input. */
  used: number
}

function tryDelimited(src: string, i: number, marker: string, style: Style, out: Run[], flush: () => void, key: "em" | "strong"): Scan | null {
  const end = src.indexOf(marker, i + marker.length)
  if (end <= i + marker.length) return null
  flush()
  scan(src.slice(i + marker.length, end), { ...style, [key]: true }, out)
  return { used: end + marker.length - i }
}

function tryCode(src: string, i: number, style: Style, out: Run[], flush: () => void): Scan | null {
  const end = src.indexOf("`", i + 1)
  if (end <= i) return null
  flush()
  out.push({ ...style, text: src.slice(i + 1, end), code: true })
  return { used: end + 1 - i }
}

function tryLink(src: string, i: number, style: Style, out: Run[], flush: () => void): Scan | null {
  const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(src.slice(i))
  if (!m) return null
  flush()
  scan(m[1], { ...style, href: SAFE_HREF.test(m[2]) ? m[2] : style.href }, out)
  return { used: m[0].length }
}

function tryMarkup(src: string, i: number, style: Style, out: Run[], flush: () => void): Scan | null {
  const ch = src[i]
  const two = src.slice(i, i + 2)
  if (two === "**" || two === "__") return tryDelimited(src, i, two, style, out, flush, "strong")
  if (ch === "*" || (ch === "_" && !isWord(src[i - 1]))) return tryDelimited(src, i, ch, style, out, flush, "em")
  if (ch === "`") return tryCode(src, i, style, out, flush)
  if (ch === "[") return tryLink(src, i, style, out, flush)
  return null
}

function scan(src: string, style: Style, out: Run[]): void {
  let buf = ""
  const flush = () => {
    if (buf) out.push({ ...style, text: buf })
    buf = ""
  }
  let i = 0
  while (i < src.length) {
    if (src[i] === "\\" && i + 1 < src.length && ESCAPABLE.includes(src[i + 1])) {
      buf += src[i + 1]
      i += 2
      continue
    }
    const hit = tryMarkup(src, i, style, out, flush)
    if (hit) i += hit.used
    else buf += src[i++]
  }
  flush()
}

/** Inline Markdown -> word tokens. Unmatched markers stay as literal text. */
export function tokensOf(src: string): Token[] {
  const runs: Run[] = []
  scan(src, {}, runs)
  const tokens: Token[] = []
  let space = false
  for (const run of runs) {
    for (const part of run.text.split(/(\s+)/)) {
      if (part === "") continue
      if (/^\s+$/.test(part)) {
        space = true
        continue
      }
      const { text: _text, ...style } = run
      tokens.push({ ...style, text: part, sp: space && tokens.length > 0 })
      space = false
    }
  }
  return tokens
}

const withBreaks = (lines: string[], extra: Partial<Token> = {}): Token[] =>
  lines.flatMap((line, i) => tokensOf(line).map((t, j) => ({ ...t, ...extra, ...(i > 0 && j === 0 ? { br: true, sp: false } : {}) })))

/* --------------------------------------------------------------- markdown */

type Line =
  | { type: "blank" }
  | { type: "hr" }
  | { type: "fence" }
  | { type: "heading"; level: number; text: string }
  | { type: "quote"; text: string }
  | { type: "item"; marker: string; text: string }
  | { type: "text"; text: string }

function classify(line: string): Line {
  if (/^\s*$/.test(line)) return { type: "blank" }
  if (/^\s*(```|~~~)/.test(line)) return { type: "fence" }
  if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) return { type: "hr" }
  const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
  if (h) return { type: "heading", level: h[1].length, text: h[2] }
  const q = /^\s*>\s?(.*)$/.exec(line)
  if (q) return { type: "quote", text: q[1] }
  const li = /^\s*([-*+]|\d{1,4}[.)])\s+(.*)$/.exec(line)
  if (li) return { type: "item", marker: /\d/.test(li[1]) ? li[1] : "•", text: li[2] }
  return { type: "text", text: line.trim() }
}

const HEADING_KIND: BlockKind[] = ["h1", "h2", "h3", "h3", "h3", "h3"]

function blockOf(l: Line): Block | null {
  if (l.type === "heading") return { kind: HEADING_KIND[l.level - 1], tokens: tokensOf(l.text) }
  if (l.type === "hr") return { kind: "hr", tokens: [] }
  if (l.type === "item") return { kind: "li", marker: l.marker, tokens: tokensOf(l.text) }
  return null
}

/** Collects consecutive text / quote lines into paragraphs and block quotes. */
class MarkdownBuilder {
  readonly blocks: Block[] = []
  private para: string[] = []
  private quote: string[] = []

  private flushPara() {
    if (this.para.length) this.blocks.push({ kind: "p", tokens: tokensOf(this.para.join(" ")) })
    this.para = []
  }
  private flushQuote() {
    if (this.quote.length) this.blocks.push({ kind: "quote", tokens: tokensOf(this.quote.join(" ")) })
    this.quote = []
  }
  flush() {
    this.flushPara()
    this.flushQuote()
  }
  add(l: Line) {
    if (l.type === "text") {
      this.flushQuote()
      this.para.push(l.text)
    } else if (l.type === "quote") {
      this.flushPara()
      this.quote.push(l.text)
    } else {
      this.flush()
      const block = blockOf(l)
      if (block) this.blocks.push(block)
    }
  }
}

/** Reads a fenced code block starting after the opening fence; returns the index of the closing fence. */
function readFence(lines: string[], open: number, out: Block[]): number {
  const code: string[] = []
  let i = open + 1
  while (i < lines.length && classify(lines[i]).type !== "fence") code.push(lines[i++])
  if (code.length) out.push({ kind: "pre", tokens: withBreaks(code.map((c) => c.replace(/ /g, " ")), { code: true }) })
  return i
}

/** Markdown subset: headings, paragraphs, block quotes, lists, fenced code, rules, and inline emphasis/code/links. */
export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n")
  const builder = new MarkdownBuilder()
  for (let i = 0; i < lines.length; i++) {
    const l = classify(lines[i])
    if (l.type === "fence") {
      builder.flush()
      i = readFence(lines, i, builder.blocks)
    } else builder.add(l)
  }
  builder.flush()
  return builder.blocks.filter((b) => b.kind === "hr" || b.tokens.length > 0)
}

/* ------------------------------------------------------------- plain text */

const HEADING_WORDS = /^(chapter|part|book|volume|section|act|canto|prologue|epilogue|preface|foreword|introduction|contents|appendix)\b/i
const ROMAN = /^[IVXLCDM]{1,8}\.?$/

/** A short paragraph that reads as a chapter or section title. */
export function looksLikeHeading(paragraph: string): boolean {
  const text = paragraph.trim()
  if (text.includes("\n") || text.length > 70 || text.length < 1) return false
  if (HEADING_WORDS.test(text) || ROMAN.test(text)) return true
  return text.length >= 4 && text === text.toUpperCase() && /\p{L}/u.test(text) && !/[.!?,;:]$/.test(text)
}

/** Short lines that each start a sentence-case line read as verse; hard-wrapped prose continues in lower case. */
const isVerse = (lines: string[]) => lines.length >= 2 && lines.every((l) => l.length <= 46 && /^[\p{Lu}\p{N}"'“‘(]/u.test(l))

/** Plain text: blank lines separate paragraphs, hard-wrapped lines are re-flowed, a short opening paragraph is the title. */
export function parsePlainText(src: string): Block[] {
  const paragraphs = src
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
  return paragraphs.map((p, index): Block => {
    const lines = p.split("\n").map((l) => l.trim())
    if (looksLikeHeading(p)) return { kind: "h2", tokens: tokensOf(p) }
    if (index === 0 && lines.length <= 3 && p.length < 120) return { kind: "title", tokens: withBreaks(lines) }
    if (isVerse(lines)) return { kind: "pre", tokens: withBreaks(lines) }
    return { kind: "p", tokens: tokensOf(lines.join(" ")) }
  })
}

/* ------------------------------------------------------------------- toc */

export interface TextHeading {
  label: string
  block: number
  level: number
}

export function textHeadings(blocks: readonly Block[]): TextHeading[] {
  const out: TextHeading[] = []
  blocks.forEach((b, block) => {
    if (HEADING_KINDS.has(b.kind)) out.push({ label: b.tokens.map((t) => t.text).join(" "), block, level: b.kind === "h1" ? 0 : b.kind === "h2" ? 1 : 2 })
  })
  return out
}

/* ------------------------------------------------------------------ html */

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }
export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c])

/** Escape `raw` and wrap matches of `re` (a global regex over RAW text) in <mark>. */
function highlighted(raw: string, re: RegExp | null): string {
  if (!re) return escapeHtml(raw)
  let out = ""
  let last = 0
  for (const m of raw.matchAll(re)) {
    if (m[0] === "") continue
    out += escapeHtml(raw.slice(last, m.index)) + `<mark>${escapeHtml(m[0])}</mark>`
    last = (m.index ?? 0) + m[0].length
  }
  return out + escapeHtml(raw.slice(last))
}

function tokenHtml(t: Token, re: RegExp | null): string {
  let html = highlighted(t.text, re)
  if (t.code) html = `<code>${html}</code>`
  if (t.strong) html = `<strong>${html}</strong>`
  if (t.em) html = `<em>${html}</em>`
  if (t.href && SAFE_HREF.test(t.href)) html = `<a href="${escapeHtml(t.href)}" target="_blank" rel="noopener noreferrer">${html}</a>`
  return `${t.br ? "<br>" : t.sp ? " " : ""}${html}`
}

/** Case-insensitive literal matcher for search highlighting. */
export function highlightPattern(query: string): RegExp | null {
  const q = query.trim()
  return q.length < 2 ? null : new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi")
}

const TAGS: Record<BlockKind, [open: string, close: string]> = {
  title: ['<div class="rd-title">', "</div>"],
  h1: ['<h2 class="rd-h1">', "</h2>"],
  h2: ['<h3 class="rd-h2">', "</h3>"],
  h3: ['<h4 class="rd-h3">', "</h4>"],
  p: ["", "</p>"],
  quote: ["", "</p></blockquote>"],
  li: ["", "</p>"],
  pre: ['<pre class="rd-pre">', "</pre>"],
  hr: ['<hr class="rd-hr">', ""],
}

function proseOpen(b: Block, from: number, to: number, n: number): string {
  const cls = ["rd-p", b.kind === "li" ? "rd-li" : "", from > 0 ? "rd-cont" : "", to < n ? "rd-open" : ""].filter(Boolean).join(" ")
  const mark = b.kind === "li" && from === 0 ? `<span class="rd-mark">${escapeHtml(b.marker ?? "•")}</span>` : ""
  const p = `<p class="${cls}">${mark}`
  return b.kind === "quote" ? `<blockquote class="rd-quote">${p}` : p
}

/** HTML for tokens [from, to) of a block. Everything from the source is escaped. */
export function fragmentHtml(b: Block, from: number, to: number, re: RegExp | null = null): string {
  const [open, close] = TAGS[b.kind]
  if (b.kind === "hr") return open
  const inner = b.tokens.slice(from, to).map((t) => tokenHtml(t, re)).join("")
  const prose = b.kind === "p" || b.kind === "quote" || b.kind === "li"
  return `${prose ? proseOpen(b, from, to, b.tokens.length) : open}${inner}${close}`
}
