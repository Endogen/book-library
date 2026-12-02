"use client"

import { memo, type ReactNode } from "react"
import { pageOfAnchor, paginate, searchBlocks, type Fragment, type Page, type PageMeasurer } from "../engine/paginator"
import { fragmentHtml, highlightPattern, parseMarkdown, parsePlainText, textHeadings, unitOffsets, type Block } from "../engine/text-model"
import { atkinson } from "../fonts"
import { alignFor, applyVars, layoutKey, typographyVars } from "../engine/typography"
import type { Anchor } from "../storage"
import { SourceBase, nextFrame, nextTask } from "./base"
import type { DocumentSource, Layout, SearchHit, SourceStatus, TocEntry } from "./types"

/** The hidden page box the paginator measures against: same width, height and typography as a real page. */
function createDomMeasurer(blocks: readonly Block[], layout: Layout): { measurer: PageMeasurer; dispose: () => void } {
  const box = document.createElement("div")
  box.className = `rd-flow rd-measure ${atkinson.variable}`
  box.setAttribute("aria-hidden", "true")
  box.style.width = `${layout.page.width - layout.pad.x * 2}px`
  box.style.height = `${layout.page.height - layout.pad.y * 2}px`
  applyVars(box, { ...typographyVars(layout.prefs), ...alignFor(layout.page.width) })
  document.body.appendChild(box)
  const nodes = (f: Fragment): Node[] => {
    const t = document.createElement("template")
    t.innerHTML = fragmentHtml(blocks[f.block], f.from, f.to)
    return [...t.content.childNodes]
  }
  let empty = true
  const measurer: PageMeasurer = {
    isEmpty: () => empty,
    probe(f) {
      const added = nodes(f)
      added.forEach((n) => box.appendChild(n))
      const fits = box.scrollHeight <= box.clientHeight + 1
      added.forEach((n) => box.removeChild(n))
      return fits
    },
    commit(f) {
      nodes(f).forEach((n) => box.appendChild(n))
      empty = false
    },
    reset() {
      box.replaceChildren()
      empty = true
    },
  }
  return { measurer, dispose: () => box.remove() }
}

const SLICE_MS = 14

/** The live content of one text page. */
const TextPage = memo(function TextPage({ html }: { html: string }) {
  return <div className="rd-flow" dangerouslySetInnerHTML={{ __html: html }} />
})

export class TextSource extends SourceBase implements DocumentSource {
  readonly kind = "text"
  readonly aspect = null
  readonly padded = true
  private readonly blocks: Block[]
  private readonly starts: number[]
  private pages: Page[] = []
  private settled = false
  private key = ""
  private run = 0
  private snapshot: SourceStatus = { pageCount: 0, settled: false }
  private readonly html = new Map<string, string>()

  constructor(text: string, markdown: boolean) {
    super()
    this.blocks = markdown ? parseMarkdown(text) : parsePlainText(text)
    this.starts = unitOffsets(this.blocks)
  }

  status(): SourceStatus {
    return this.snapshot
  }

  configure(layout: Layout): void {
    const key = layoutKey(layout.prefs, layout.page, layout.pad)
    if (key === this.key) return
    this.key = key
    void this.paginateAll(layout, ++this.run)
  }

  private publish(): void {
    this.snapshot = { pageCount: this.pages.length, settled: this.settled }
    this.emit()
  }

  private async paginateAll(layout: Layout, run: number): Promise<void> {
    this.settled = false
    const { measurer, dispose } = createDomMeasurer(this.blocks, layout)
    try {
      await nextFrame()
      await document.fonts?.ready
      if (run !== this.run) return
      const pages: Page[] = []
      this.html.clear()
      let sliceStart = performance.now()
      let published = false
      for (const page of paginate(this.blocks, measurer)) {
        pages.push(page)
        const slow = performance.now() - sliceStart > SLICE_MS
        if (!published || slow) {
          this.pages = pages
          this.publish()
          published = true
          await nextTask()
          if (run !== this.run) return
          sliceStart = performance.now()
        }
      }
      this.pages = pages
      this.settled = true
      this.publish()
    } finally {
      dispose()
    }
  }

  toc(): TocEntry[] {
    return textHeadings(this.blocks).map((h) => ({ id: `h${h.block}`, label: h.label, level: h.level, anchor: { k: "u", u: this.starts[h.block] } }))
  }

  anchorOfPage(page: number): Anchor {
    return { k: "u", u: this.pages[Math.min(Math.max(0, page), this.pages.length - 1)]?.anchor ?? 0 }
  }

  pageOfAnchor(anchor: Anchor): number {
    if (anchor.k !== "u" || this.pages.length === 0) return -1
    const last = this.pages[this.pages.length - 1]
    const lastUnit = last.fragments[last.fragments.length - 1]
    const end = this.starts[lastUnit.block] + lastUnit.to
    if (!this.settled && anchor.u >= end) return -1
    return pageOfAnchor(this.pages, anchor.u)
  }

  private htmlOf(page: number, query: string): string {
    const key = `${page}|${query}`
    const cached = this.html.get(key)
    if (cached !== undefined) return cached
    const re = highlightPattern(query)
    const html = (this.pages[page]?.fragments ?? []).map((f) => fragmentHtml(this.blocks[f.block], f.from, f.to, re)).join("")
    if (this.html.size > 80) this.html.clear()
    this.html.set(key, html)
    return html
  }

  renderPage(page: number, query: string): ReactNode {
    return <TextPage html={this.htmlOf(page, query)} />
  }

  async search(query: string): Promise<SearchHit[]> {
    return searchBlocks(this.blocks, query).map((h) => ({ anchor: { k: "u", u: h.anchor }, snippet: h.snippet }))
  }

  dispose(): void {
    this.run++
    super.dispose()
  }
}
