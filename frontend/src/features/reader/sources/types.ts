import type { ReactNode } from "react"
import type { ReaderPrefs } from "../engine/prefs"
import type { Anchor } from "../storage"

export interface Layout {
  /** One page, in CSS px. */
  page: { width: number; height: number }
  /** Margins inside a page for text-like documents. */
  pad: { x: number; y: number }
  prefs: ReaderPrefs
  /** Device pixel ratio used for canvas rendering. */
  dpr: number
}

export interface TocEntry {
  id: string
  label: string
  /** Nesting depth, 0 = top level. */
  level: number
  anchor: Anchor
}

export interface SearchHit {
  anchor: Anchor
  snippet: string
}

export interface SourceStatus {
  pageCount: number
  /** False while pages are still being laid out in the background (the count may grow). */
  settled: boolean
}

/**
 * A readable document, whatever the format: it knows how many pages it has at the current layout,
 * what is on each page and how to find a place again after the layout changed.
 */
export interface DocumentSource {
  readonly kind: "text" | "epub" | "pdf"
  /** Natural page width/height (PDF); null lets the reader choose a book proportion. */
  readonly aspect: number | null
  /** Text-like pages get margins, a PDF page fills the sheet. */
  readonly padded: boolean
  subscribe(listener: () => void): () => void
  /** Bumps whenever status or page content changes (for useSyncExternalStore). */
  getVersion(): number
  status(): SourceStatus
  /** (Re)lay the document out. `focus` is the place to lay out first. */
  configure(layout: Layout, focus: Anchor | null): void
  toc(): TocEntry[]
  anchorOfPage(page: number): Anchor
  /** Page showing `anchor`, or -1 when that part of the document is not laid out yet. */
  pageOfAnchor(anchor: Anchor): number
  renderPage(page: number, query: string): ReactNode
  prefetch?(pages: readonly number[]): void
  /** Documents with internal links call this to jump somewhere (set by the reader). */
  setLinkHandler?(handler: ((anchor: Anchor) => void) | null): void
  search?(query: string, signal: AbortSignal): Promise<SearchHit[]>
  dispose(): void
}
