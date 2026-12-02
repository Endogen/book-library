"use client"

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { ReaderPrefs } from "./engine/prefs"
import { clampSpread, fitPageBox, layoutModeFor, leadPage, spreadCount, spreadOfPage, type LayoutMode } from "./engine/spread"
import { layoutKey, padFor } from "./engine/typography"
import type { DocumentSource, Layout, SearchHit, TocEntry } from "./sources/types"
import { readerStore, toggleBookmark, bookmarksOnPage, type Anchor, type Bookmark } from "./storage"

/** Proportion of a page when the document has none of its own (a trade paperback). */
export const BOOK_ASPECT = 0.68

export interface Stage {
  width: number
  height: number
}

/**
 * Where the reader is, in a way that survives re-layout: a document `anchor`. The visible page and spread are
 * derived from it every render, so changing the font, the window or the layout mode never loses the place.
 */
export function useReaderView(source: DocumentSource, fileId: string, stage: Stage, prefs: ReaderPrefs) {
  useSyncExternalStore(source.subscribe, source.getVersion, source.getVersion)
  const status = source.status()
  const [anchor, setAnchor] = useState<Anchor | null>(() => readerStore.loadPosition(fileId)?.anchor ?? null)
  const anchorRef = useRef(anchor)
  useEffect(() => {
    anchorRef.current = anchor
    if (anchor) readerStore.savePosition(fileId, { anchor, at: Date.now() })
  }, [anchor, fileId])

  const mode: LayoutMode = layoutModeFor(stage.width, stage.height)
  const box = useMemo(() => fitPageBox(stage, mode, source.aspect ?? BOOK_ASPECT), [stage, mode, source.aspect])
  const pad = useMemo(() => (source.padded ? padFor(box) : { x: 0, y: 0 }), [box, source.padded])
  const key = layoutKey(prefs, box, pad)
  const dpr = typeof window === "undefined" ? 1 : Math.min(2.5, window.devicePixelRatio || 1)
  useEffect(() => {
    if (box.width < 120 || box.height < 160) return
    const layout: Layout = { page: box, pad, prefs, dpr }
    source.configure(layout, anchorRef.current)
    // `key` stands for box, pad and prefs; dpr is stable for a session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, key, dpr])

  const pageCount = status.pageCount
  const page = anchor === null ? (pageCount > 0 ? 0 : -1) : source.pageOfAnchor(anchor)
  const total = spreadCount(pageCount, mode)
  const spread = page < 0 ? 0 : clampSpread(spreadOfPage(page, mode), pageCount, mode)
  const lead = page < 0 ? 0 : leadPage(spread, mode, pageCount)
  const ready = pageCount > 0 && page >= 0 && box.width >= 120

  const goToSpread = useCallback(
    (target: number) => setAnchor(source.anchorOfPage(leadPage(clampSpread(target, source.status().pageCount, mode), mode, source.status().pageCount))),
    [source, mode],
  )
  const goToPage = useCallback((p: number) => setAnchor(source.anchorOfPage(Math.max(0, Math.min(p, source.status().pageCount - 1)))), [source])
  const goToAnchor = useCallback((a: Anchor) => setAnchor(a), [])
  useEffect(() => {
    source.setLinkHandler?.(goToAnchor)
    return () => source.setLinkHandler?.(null)
  }, [source, goToAnchor])

  return { status, mode, box, pad, anchor, page, lead, spread, total, ready, pageCount, goToSpread, goToPage, goToAnchor }
}

/** Draws the pages around the one being read ahead of time (canvas formats only). */
export function usePrefetch(source: DocumentSource, lead: number, ready: boolean): void {
  useEffect(() => {
    if (ready) void source.prefetch?.([lead + 1, lead + 2, lead + 3, lead - 1, lead - 2])
  }, [source, lead, ready])
}

/** Bookmarks of one file, persisted. */
export function useBookmarks(fileId: string) {
  const [list, setList] = useState<Bookmark[]>(() => readerStore.loadBookmarks(fileId))
  useEffect(() => readerStore.saveBookmarks(fileId, list), [fileId, list])
  const toggle = useCallback(
    (source: DocumentSource, page: number, label: string) =>
      setList((current) => toggleBookmark(current, page, source.anchorOfPage(page), label, (a) => source.pageOfAnchor(a))),
    [],
  )
  const remove = useCallback((id: string) => setList((current) => current.filter((b) => b.id !== id)), [])
  return { list, toggle, remove }
}

export function isBookmarked(list: readonly Bookmark[], source: DocumentSource, page: number): boolean {
  return bookmarksOnPage(list, page, (a) => source.pageOfAnchor(a)).length > 0
}

/** The contents entry the reader is in: the last one that starts on or before the current page. */
export function currentTocEntry(toc: readonly TocEntry[], source: DocumentSource, page: number): TocEntry | null {
  let best: TocEntry | null = null
  let bestPage = -1
  for (const entry of toc) {
    const p = source.pageOfAnchor(entry.anchor)
    if (p >= 0 && p <= page && p >= bestPage) {
      best = entry
      bestPage = p
    }
  }
  return best
}

/** Debounced full-text search over the open document. */
export function useDocumentSearch(source: DocumentSource) {
  const [query, setQuery] = useState("")
  const [result, setResult] = useState<{ query: string; hits: SearchHit[] }>({ query: "", hits: [] })
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2 || !source.search) return
    const ctrl = new AbortController()
    const timer = setTimeout(() => {
      source
        .search?.(q, ctrl.signal)
        .then((hits) => !ctrl.signal.aborted && setResult({ query: q, hits }))
        .catch(() => undefined)
    }, 240)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [source, query])
  const q = query.trim()
  const hits = q.length >= 2 && result.query === q ? result.hits : []
  return { query, setQuery, hits, searching: q.length >= 2 && result.query !== q, highlight: q.length >= 2 ? q : "" }
}
