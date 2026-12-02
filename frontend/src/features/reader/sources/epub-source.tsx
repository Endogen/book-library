"use client"

import { memo, useEffect, useRef, type ReactNode } from "react"
import { columnCount, columnShift, fractionOfColumn, locatePage, measureOrder, pageOfChapterFraction, totalPages } from "../engine/epub-pages"
import { cleanCss, resolveMarkers, sanitizeChapter } from "../engine/epub-html"
import { alignFor, applyVars, layoutKey, typographyVars } from "../engine/typography"
import { atkinson } from "../fonts"
import type { Anchor } from "../storage"
import { SourceBase, nextFrame, nextTask } from "./base"
import { COLUMN_GAP, epubBaseCss } from "./epub-css"
import { highlightTextNodes } from "./epub-dom"
import type { DocumentSource, Layout, SearchHit, SourceStatus, TocEntry } from "./types"

/** The few parts of epubjs the reader touches (its own typings are loose). */
interface SectionLike {
  index: number
  url: string
  linear: boolean
  load(request: (path: string) => Promise<unknown>): Promise<unknown>
  unload(): void
}
interface NavLike {
  href: string
  label: string
  subitems?: NavLike[]
}
interface BookLike {
  ready: Promise<unknown>
  archive: { getText(path: string): Promise<string>; createUrl(path: string, o: { base64: boolean }): Promise<string>; revokeUrl?(path: string): void }
  load(path: string): Promise<unknown>
  spine: { get(target: number): SectionLike | null; length?: number }
  loaded: { navigation: Promise<{ toc: NavLike[] }> }
  destroy(): void
}

export interface ChapterData {
  html: string
  css: string
  text: string
}

interface TocRaw {
  label: string
  level: number
  chapter: number
  frag: string
}

const DESTROY_DELAY_MS = 6000
const MAX_HITS = 200
const IMAGE_WAIT_MS = 1800

const basename = (p: string) => p.split("/").pop() ?? p

function flatten(items: readonly NavLike[], level = 0): { label: string; href: string; level: number }[] {
  return items.flatMap((i) => [{ label: i.label.trim(), href: i.href, level }, ...flatten(i.subitems ?? [], level + 1)])
}

/** Waits until the images inside `root` are decoded (or a deadline passes) so the measured length is final. */
async function imagesSettled(root: ParentNode): Promise<void> {
  const pending = [...root.querySelectorAll("img")].filter((i) => !i.complete)
  if (pending.length === 0) return
  const done = Promise.all(pending.map((i) => new Promise<void>((r) => (i.addEventListener("load", () => r(), { once: true }), i.addEventListener("error", () => r(), { once: true })))))
  await Promise.race([done, new Promise((r) => setTimeout(r, IMAGE_WAIT_MS))])
}

function mountFlow(root: ShadowRoot, data: ChapterData, layout: Layout, column: number, query: string): void {
  const w = layout.page.width - layout.pad.x * 2
  const h = layout.page.height - layout.pad.y * 2
  root.innerHTML = `<style>${epubBaseCss(w, h)}${data.css}</style><div class="ep-view"><div class="ep-flow" style="transform:translateX(${columnShift(column, w, COLUMN_GAP)}px)">${data.html}</div></div>`
  if (query) highlightTextNodes(root.querySelector(".ep-flow"), query)
}

interface PageProps {
  source: EpubSource
  chapter: number
  column: number
  query: string
  layout: Layout
  layoutId: string
}

/** One page: a shadow root holding the chapter, shifted to the right column. */
const EpubPage = memo(
  function EpubPage({ source, chapter, column, query, layout }: PageProps) {
    const hostRef = useRef<HTMLDivElement>(null)
    const data = source.dataOf(chapter)
    useEffect(() => {
      const host = hostRef.current
      if (!host || !data) return
      let root = host.shadowRoot
      if (!root) {
        root = host.attachShadow({ mode: "open" })
        root.addEventListener("click", (e) => {
          const el = e.target instanceof Element ? e.target.closest("a") : null
          if (el?.hasAttribute("data-ep-path")) {
            e.preventDefault()
            source.follow(el.getAttribute("data-ep-path") ?? "", el.getAttribute("data-ep-frag") ?? "")
          }
        })
      }
      mountFlow(root, data, layout, column, query)
    }, [source, data, layout, column, query])
    return <div ref={hostRef} style={{ width: layout.page.width - layout.pad.x * 2, height: layout.page.height - layout.pad.y * 2 }} />
  },
  (a, b) => a.source === b.source && a.chapter === b.chapter && a.column === b.column && a.query === b.query && a.layoutId === b.layoutId,
)

export class EpubSource extends SourceBase implements DocumentSource {
  readonly kind = "epub"
  readonly aspect = null
  readonly padded = true
  private readonly chapters = new Map<number, Promise<ChapterData>>()
  private readonly loaded = new Map<number, ChapterData>()
  private counts: (number | undefined)[] = []
  private layout: Layout | null = null
  private key = ""
  private run = 0
  private snapshot: SourceStatus = { pageCount: 0, settled: false }
  private readonly fragFraction = new Map<string, number>()
  private readonly tocRaw: TocRaw[]
  private readonly indexByUrl = new Map<string, number>()
  private linkHandler: ((anchor: Anchor) => void) | null = null

  private constructor(
    private readonly book: BookLike,
    private readonly sections: SectionLike[],
    nav: NavLike[],
  ) {
    super()
    sections.forEach((s, i) => this.indexByUrl.set(s.url, i))
    this.tocRaw = flatten(nav).flatMap((n) => {
      const [file, frag = ""] = n.href.split("#")
      const chapter = this.indexOfHref(file)
      return chapter < 0 ? [] : [{ label: n.label, level: n.level, chapter, frag: decodeURIComponent(frag) }]
    })
  }

  static async open(url: string): Promise<EpubSource> {
    const res = await fetch(url, { credentials: "include" })
    if (!res.ok) throw new Error("The EPUB file could not be loaded.")
    const buffer = await res.arrayBuffer()
    const { default: ePub } = await import("epubjs")
    const book = ePub(buffer) as unknown as BookLike
    await book.ready
    const all: SectionLike[] = []
    for (let i = 0; ; i++) {
      const s = book.spine.get(i)
      if (!s) break
      all.push(s)
    }
    if (all.length === 0) throw new Error("This EPUB has no readable chapters.")
    const linear = all.filter((s) => s.linear !== false)
    const nav = await book.loaded.navigation.then((n) => n.toc).catch(() => [])
    return new EpubSource(book, linear.length ? linear : all, nav)
  }

  private indexOfHref(file: string): number {
    if (!file) return -1
    const decoded = decodeURI(file)
    const exact = this.sections.findIndex((s) => s.url === decoded || s.url.endsWith(`/${decoded}`))
    return exact >= 0 ? exact : this.sections.findIndex((s) => basename(s.url) === basename(decoded))
  }

  /** The chapter after it was loaded, or undefined (pages only exist for loaded chapters). */
  dataOf(chapter: number): ChapterData | undefined {
    return this.loaded.get(chapter)
  }

  private chapter(index: number): Promise<ChapterData> {
    const cached = this.chapters.get(index)
    if (cached) return cached
    const task = this.loadChapter(index)
    this.chapters.set(index, task)
    task.catch(() => this.chapters.delete(index))
    return task
  }

  private async loadChapter(index: number): Promise<ChapterData> {
    const section = this.sections[index]
    const root: unknown = await section.load((p) => this.book.load(p))
    if (!(root instanceof Element)) throw new Error("A chapter could not be read.")
    const clean = sanitizeChapter(root, section.url)
    section.unload()
    const sheets = await Promise.all(clean.stylesheets.map((p) => this.book.archive.getText(p).catch(() => "")))
    const urls = new Map<string, string>()
    await Promise.all(
      clean.assets.map(async (p) => {
        try {
          urls.set(p, await this.book.archive.createUrl(p, { base64: false }))
        } catch {
          /* a missing image leaves an empty slot */
        }
      }),
    )
    const data: ChapterData = {
      html: resolveMarkers(clean.html, urls),
      css: [...sheets, ...clean.styles].map((c) => cleanCss(c)).join("\n"),
      text: clean.text,
    }
    this.loaded.set(index, data)
    return data
  }

  status(): SourceStatus {
    return this.snapshot
  }

  private publish(settled: boolean): void {
    this.snapshot = { pageCount: totalPages(this.counts), settled }
    this.emit()
  }

  configure(layout: Layout, focus: Anchor | null): void {
    const key = layoutKey(layout.prefs, layout.page, layout.pad)
    if (key === this.key) return
    this.key = key
    this.layout = layout
    this.counts = new Array<number | undefined>(this.sections.length).fill(undefined)
    this.fragFraction.clear()
    void this.measureAll(layout, ++this.run, focus?.k === "c" ? focus.c : 0)
  }

  private createHost(layout: Layout): { host: HTMLDivElement; root: ShadowRoot } {
    const host = document.createElement("div")
    host.setAttribute("aria-hidden", "true")
    host.className = atkinson.variable
    host.style.cssText = "position:fixed;left:-99999px;top:0;visibility:hidden;pointer-events:none"
    applyVars(host, { ...typographyVars(layout.prefs), ...alignFor(layout.page.width) })
    document.body.appendChild(host)
    return { host, root: host.attachShadow({ mode: "open" }) }
  }

  /** Lays one chapter out in a hidden box: how many columns it needs and where the wanted fragments sit. */
  private async probe(chapter: number, layout: Layout, frags: readonly string[]): Promise<{ count: number; fractions: Map<string, number> }> {
    const data = await this.chapter(chapter)
    const { host, root } = this.createHost(layout)
    try {
      mountFlow(root, data, layout, 0, "")
      await imagesSettled(root)
      const flow = root.querySelector<HTMLElement>(".ep-flow")
      const w = layout.page.width - layout.pad.x * 2
      const count = columnCount(flow?.scrollWidth ?? 0, w, COLUMN_GAP)
      const fractions = new Map<string, number>()
      const origin = flow?.getBoundingClientRect().left ?? 0
      for (const frag of frags) {
        const el = root.getElementById(frag)
        if (!el) continue
        const col = Math.floor((el.getBoundingClientRect().left - origin) / (w + COLUMN_GAP))
        fractions.set(frag, fractionOfColumn(Math.min(count - 1, Math.max(0, col)), count))
      }
      return { count, fractions }
    } finally {
      host.remove()
    }
  }

  private async measureAll(layout: Layout, run: number, focus: number): Promise<void> {
    await nextFrame()
    await document.fonts?.ready
    for (const chapter of measureOrder(this.sections.length, focus)) {
      if (run !== this.run) return
      try {
        const frags = this.tocRaw.filter((t) => t.chapter === chapter && t.frag).map((t) => t.frag)
        const { count, fractions } = await this.probe(chapter, layout, frags)
        if (run !== this.run) return
        fractions.forEach((f, frag) => this.fragFraction.set(`${chapter}#${frag}`, f))
        this.counts[chapter] = count
      } catch {
        this.counts[chapter] = 1 // an unreadable chapter becomes a single (empty) page instead of blocking the book
      }
      this.publish(false)
      await nextTask()
    }
    if (run === this.run) this.publish(true)
  }

  toc(): TocEntry[] {
    return this.tocRaw.map((t, i) => ({
      id: `t${i}`,
      label: t.label,
      level: t.level,
      anchor: { k: "c", c: t.chapter, f: (t.frag && this.fragFraction.get(`${t.chapter}#${t.frag}`)) || 0 },
    }))
  }

  anchorOfPage(page: number): Anchor {
    const at = locatePage(this.counts, Math.max(0, page))
    if (!at) return { k: "c", c: Math.max(0, this.counts.length - 1), f: 0 }
    return { k: "c", c: at.chapter, f: fractionOfColumn(at.column, at.count) }
  }

  pageOfAnchor(anchor: Anchor): number {
    return anchor.k === "c" ? pageOfChapterFraction(this.counts, anchor.c, anchor.f) : -1
  }

  renderPage(page: number, query: string): ReactNode {
    const at = locatePage(this.counts, page)
    if (!at || !this.layout || !this.loaded.has(at.chapter)) return null
    const layoutId = this.key
    return <EpubPage source={this} chapter={at.chapter} column={at.column} query={query} layout={this.layout} layoutId={layoutId} />
  }

  setLinkHandler(handler: ((anchor: Anchor) => void) | null): void {
    this.linkHandler = handler
  }

  /** Called by links inside a page. */
  follow(path: string, frag: string): void {
    const chapter = this.indexByUrl.get(path)
    const layout = this.layout
    if (chapter === undefined || !layout || !this.linkHandler) return
    const go = this.linkHandler
    if (!frag) return go({ k: "c", c: chapter, f: 0 })
    void this.probe(chapter, layout, [frag]).then((r) => go({ k: "c", c: chapter, f: r.fractions.get(frag) ?? 0 })).catch(() => go({ k: "c", c: chapter, f: 0 }))
  }

  async search(query: string, signal: AbortSignal): Promise<SearchHit[]> {
    const needle = query.trim().toLowerCase()
    const hits: SearchHit[] = []
    if (!needle) return hits
    for (let c = 0; c < this.sections.length && hits.length < MAX_HITS; c++) {
      if (signal.aborted) break
      const { text } = await this.chapter(c).catch(() => ({ text: "" }))
      const lower = text.toLowerCase()
      for (let at = lower.indexOf(needle); at !== -1 && hits.length < MAX_HITS; at = lower.indexOf(needle, at + needle.length)) {
        const from = Math.max(0, at - 36)
        hits.push({ anchor: { k: "c", c, f: at / Math.max(1, text.length) }, snippet: `${from > 0 ? "…" : ""}${text.slice(from, at + needle.length + 60)}…` })
      }
      await nextTask()
    }
    return hits
  }

  dispose(): void {
    this.run++
    super.dispose()
    // epubjs keeps building blob URLs for the whole archive in the background; let that finish before tearing down.
    const book = this.book
    setTimeout(() => {
      try {
        book.destroy()
      } catch {
        /* already gone */
      }
    }, DESTROY_DELAY_MS)
  }
}
