"use client"

import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist"
import type { TextItem } from "pdfjs-dist/types/src/display/api"
import { memo, useEffect, useRef, useState, type ReactNode } from "react"
import { fitInto, matchBoxes, occurrences, pageText, snippetAt, type Box, type PdfTextItem } from "../engine/pdf-text"
import type { Anchor } from "../storage"
import { SourceBase, nextTask } from "./base"
import type { DocumentSource, Layout, SearchHit, SourceStatus, TocEntry } from "./types"
import { withBase } from "@/lib/base-path"

const ASSETS = withBase("/pdfjs/")
const CACHE_PAGES = 10
const MAX_HITS = 200
const MAX_OUTLINE = 400

type Pdfjs = typeof import("pdfjs-dist")

let pdfjsPromise: Promise<Pdfjs> | null = null

/** pdf.js with its worker wired the way Next/Turbopack bundles it (one shared worker for the session). */
function loadPdfjs(): Promise<Pdfjs> {
  pdfjsPromise ??= import("pdfjs-dist").then((pdfjs) => {
    if (!pdfjs.GlobalWorkerOptions.workerPort) pdfjs.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" })
    return pdfjs
  })
  return pdfjsPromise
}

interface OutlineNode {
  title: string
  dest: string | unknown[] | null
  items: OutlineNode[]
}

async function pageIndexOf(doc: PDFDocumentProxy, dest: OutlineNode["dest"]): Promise<number | null> {
  try {
    const explicit = typeof dest === "string" ? await doc.getDestination(dest) : dest
    const target: unknown = explicit?.[0]
    if (typeof target === "number") return target
    if (target && typeof target === "object") return await doc.getPageIndex(target as Parameters<PDFDocumentProxy["getPageIndex"]>[0])
  } catch {
    /* a broken bookmark is skipped */
  }
  return null
}

async function readOutline(doc: PDFDocumentProxy): Promise<TocEntry[]> {
  const outline = (await doc.getOutline().catch(() => null)) as OutlineNode[] | null
  if (!outline) return []
  const flat: { title: string; dest: OutlineNode["dest"]; level: number }[] = []
  const walk = (nodes: OutlineNode[], level: number) =>
    nodes.forEach((n) => {
      if (flat.length < MAX_OUTLINE) flat.push({ title: n.title, dest: n.dest, level })
      walk(n.items ?? [], level + 1)
    })
  walk(outline, 0)
  const pages = await Promise.all(flat.map((f) => pageIndexOf(doc, f.dest)))
  return flat.flatMap((f, i) => {
    const p = pages[i]
    return p === null ? [] : [{ id: `o${i}`, label: f.title.trim() || `Page ${p + 1}`, level: f.level, anchor: { k: "p", p } as Anchor }]
  })
}

interface Highlights {
  size: { width: number; height: number }
  boxes: Box[]
}

interface PageProps {
  source: PdfSource
  page: number
  query: string
  layoutId: string
  width: number
  height: number
  theme: string
}

/** Page canvases blend with the paper colour: multiplied on light themes, inverted on night. */
function canvasStyle(theme: string, w: number, h: number) {
  const night = theme === "night"
  return {
    width: w,
    height: h,
    mixBlendMode: night ? "screen" : "multiply",
    filter: night ? "invert(0.9) hue-rotate(180deg) contrast(0.9)" : undefined,
  } as const
}

const PdfPage = memo(
  function PdfPage({ source, page, query, width, height, theme }: PageProps) {
    const ref = useRef<HTMLCanvasElement>(null)
    const key = `${page}|${width}x${height}`
    const [drawn, setDrawn] = useState<string | null>(null)
    const [failed, setFailed] = useState<string | null>(null)
    const [hl, setHl] = useState<{ key: string; value: Highlights | null } | null>(null)
    useEffect(() => {
      let live = true
      source.bitmap(page).then((bitmap) => {
        const canvas = ref.current
        if (!live || !canvas) return
        if (!bitmap) return setFailed(key)
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        canvas.getContext("2d")?.drawImage(bitmap, 0, 0)
        setDrawn(key)
      })
      return () => {
        live = false
      }
    }, [source, page, key])
    const hlKey = `${key}|${query}`
    useEffect(() => {
      let live = true
      if (!query.trim()) return
      source
        .highlights(page, query)
        .catch(() => null) // a page that cannot be read simply has nothing to mark
        .then((value) => live && setHl({ key: hlKey, value }))
      return () => {
        live = false
      }
    }, [source, page, query, hlKey])
    const size = source.sizeOf(page)
    const showHl = hl?.key === hlKey ? hl.value : null
    return (
      <div className="relative flex items-center justify-center" style={{ width, height }}>
        <div className="relative" style={{ width: size.width, height: size.height }}>
          <canvas ref={ref} aria-hidden="true" className="block transition-opacity duration-300" style={{ ...canvasStyle(theme, size.width, size.height), opacity: drawn === key ? 1 : 0 }} />
          {showHl?.boxes.map((b, i) => (
            <span key={i} aria-hidden="true" className="pointer-events-none absolute" style={{ left: b.x, top: b.y, width: b.w, height: b.h, background: "var(--rd-mark)", mixBlendMode: "multiply", opacity: 0.85 }} />
          ))}
        </div>
        {drawn !== key && failed !== key && (
          <div className="absolute inset-0 grid place-items-center" aria-hidden="true">
            <span className="h-px w-16 animate-pulse bg-[var(--rd-muted)]" />
          </div>
        )}
        {failed === key && <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-[var(--rd-muted)]">This page could not be drawn.</p>}
      </div>
    )
  },
  (a, b) => a.source === b.source && a.page === b.page && a.query === b.query && a.layoutId === b.layoutId && a.theme === b.theme,
)

export class PdfSource extends SourceBase implements DocumentSource {
  readonly kind = "pdf"
  readonly padded = false
  private layout: Layout | null = null
  private layoutId = ""
  private snapshot: SourceStatus
  private readonly cache = new Map<number, HTMLCanvasElement>()
  private readonly inflight = new Map<number, Promise<HTMLCanvasElement | null>>()
  private readonly sizes = new Map<number, { width: number; height: number }>()
  private readonly texts = new Map<number, Promise<{ items: PdfTextItem[]; text: string }>>()
  private generation = 0

  private constructor(
    private readonly doc: PDFDocumentProxy,
    private readonly firstPage: { width: number; height: number },
    private readonly outline: TocEntry[],
    private readonly destroyTask: () => void,
  ) {
    super()
    this.aspect = firstPage.width / firstPage.height
    this.snapshot = { pageCount: doc.numPages, settled: true }
  }

  readonly aspect: number

  static async open(url: string): Promise<PdfSource> {
    const pdfjs = await loadPdfjs()
    const task = pdfjs.getDocument({
      url,
      withCredentials: true,
      disableAutoFetch: true,
      cMapUrl: `${ASSETS}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${ASSETS}standard_fonts/`,
      wasmUrl: `${ASSETS}wasm/`,
      iccUrl: `${ASSETS}iccs/`,
    })
    const destroy = () => void task.destroy()
    try {
      const doc = await task.promise
      const first = await doc.getPage(1)
      const vp = first.getViewport({ scale: 1 })
      first.cleanup()
      return new PdfSource(doc, { width: vp.width, height: vp.height }, await readOutline(doc), destroy)
    } catch (error) {
      destroy() // the loading task (and its worker side) must not outlive a document we cannot open
      throw error
    }
  }

  status(): SourceStatus {
    return this.snapshot
  }

  configure(layout: Layout): void {
    const id = `${layout.page.width}x${layout.page.height}@${layout.dpr}`
    if (id === this.layoutId) return
    this.layoutId = id
    this.layout = layout
    this.generation++
    this.cache.clear()
    this.inflight.clear()
    this.emit()
  }

  toc(): TocEntry[] {
    return this.outline
  }

  anchorOfPage(page: number): Anchor {
    return { k: "p", p: Math.min(Math.max(0, page), this.doc.numPages - 1) }
  }

  pageOfAnchor(anchor: Anchor): number {
    return anchor.k === "p" ? Math.min(anchor.p, this.doc.numPages - 1) : -1
  }

  /** CSS size a page occupies inside the sheet (pages of different formats are letter-boxed). */
  sizeOf(page: number): { width: number; height: number } {
    const box = this.layout?.page ?? this.firstPage
    const natural = this.sizes.get(page) ?? this.firstPage
    const fit = fitInto(natural, box)
    return { width: Math.floor(fit.width), height: Math.floor(fit.height) }
  }

  private async draw(page: number, generation: number): Promise<HTMLCanvasElement | null> {
    const layout = this.layout
    if (!layout) return null
    const p: PDFPageProxy = await this.doc.getPage(page + 1)
    const natural = p.getViewport({ scale: 1 })
    this.sizes.set(page, { width: natural.width, height: natural.height })
    const fit = fitInto(natural, layout.page)
    const viewport = p.getViewport({ scale: fit.scale * layout.dpr })
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.floor(viewport.width))
    canvas.height = Math.max(1, Math.floor(viewport.height))
    await p.render({ canvas, viewport }).promise
    p.cleanup()
    if (generation !== this.generation) return null
    return canvas
  }

  /** The rendered page, from cache when possible. Resolves to null when drawing failed or the layout changed meanwhile. */
  bitmap(page: number): Promise<HTMLCanvasElement | null> {
    const hit = this.cache.get(page)
    if (hit) {
      this.cache.delete(page)
      this.cache.set(page, hit) // most recently used goes last
      return Promise.resolve(hit)
    }
    const pending = this.inflight.get(page)
    if (pending) return pending
    const generation = this.generation
    const task = this.draw(page, generation)
      .then((canvas) => {
        if (canvas && generation === this.generation) {
          this.cache.set(page, canvas)
          while (this.cache.size > CACHE_PAGES) this.cache.delete(this.cache.keys().next().value as number)
          this.emit() // the page's real size may differ from the first page's
        }
        return canvas
      })
      .catch(() => null)
      .finally(() => {
        if (this.inflight.get(page) === task) this.inflight.delete(page) // a newer layout may have replaced this entry
      })
    this.inflight.set(page, task)
    return task
  }

  async prefetch(pages: readonly number[]): Promise<void> {
    for (const page of pages) {
      if (page < 0 || page >= this.doc.numPages) continue
      await nextTask()
      if (this.disposed) return
      await this.bitmap(page)
    }
  }

  renderPage(page: number, query: string): ReactNode {
    const layout = this.layout
    if (!layout) return null
    const { width, height } = layout.page
    return <PdfPage source={this} page={page} query={query} layoutId={this.layoutId} width={width} height={height} theme={layout.prefs.theme} />
  }

  private textOf(page: number): Promise<{ items: PdfTextItem[]; text: string }> {
    const cached = this.texts.get(page)
    if (cached) return cached
    const task = this.doc
      .getPage(page + 1)
      .then(async (p) => {
        const content = await p.getTextContent()
        p.cleanup()
        const items = content.items.filter((i): i is TextItem => "str" in i).map((i) => ({ str: i.str, transform: i.transform as number[], width: i.width, height: i.height }))
        return { items, text: pageText(items) }
      })
      .catch(() => ({ items: [], text: "" }))
    this.texts.set(page, task)
    return task
  }

  /** Boxes (in CSS px of the displayed page) around the hits of `query` on a page. */
  async highlights(page: number, query: string): Promise<Highlights | null> {
    const [{ items }, p] = await Promise.all([this.textOf(page), this.doc.getPage(page + 1)])
    const size = this.sizeOf(page)
    const natural = p.getViewport({ scale: 1 })
    p.cleanup()
    const k = size.width / natural.width
    const boxes = matchBoxes(items, query).map((b) => ({ x: b.x * k, y: (natural.height - b.y - b.h) * k, w: b.w * k, h: b.h * k }))
    return { size, boxes }
  }

  async search(query: string, signal: AbortSignal): Promise<SearchHit[]> {
    const hits: SearchHit[] = []
    for (let page = 0; page < this.doc.numPages && hits.length < MAX_HITS; page++) {
      if (signal.aborted) break
      const { text } = await this.textOf(page)
      for (const at of occurrences(text, query, MAX_HITS - hits.length)) hits.push({ anchor: { k: "p", p: page }, snippet: snippetAt(text, at, query.trim().length) })
      if (page % 4 === 3) await nextTask()
    }
    return hits
  }

  dispose(): void {
    this.generation++
    super.dispose()
    this.cache.clear()
    this.destroyTask()
  }
}
