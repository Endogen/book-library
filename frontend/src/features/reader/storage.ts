/**
 * Everything the reader remembers lives in localStorage (no backend involved): preferences, the last
 * position per file, bookmarks per file, and which file of a book was opened last.
 * Stored data is untrusted: every read is validated and wrapped in try/catch.
 */
import { parsePrefs, type ReaderPrefs } from "./engine/prefs"

/** Format-independent, serialisable place in a document. */
export type Anchor =
  | { k: "u"; u: number } // text: global word index
  | { k: "c"; c: number; f: number } // epub: spine index + fraction of the chapter
  | { k: "p"; p: number } // pdf: page index

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)

const nonNegative = (v: unknown): v is number => isNum(v) && v >= 0

export function parseAnchor(raw: unknown): Anchor | null {
  if (typeof raw !== "object" || raw === null) return null
  const r = raw as Record<string, unknown>
  switch (r.k) {
    case "u":
      return nonNegative(r.u) ? { k: "u", u: Math.floor(r.u) } : null
    case "p":
      return nonNegative(r.p) ? { k: "p", p: Math.floor(r.p) } : null
    case "c":
      return nonNegative(r.c) && isNum(r.f) ? { k: "c", c: Math.floor(r.c), f: Math.min(1, Math.max(0, r.f)) } : null
    default:
      return null
  }
}

export interface StoredPosition {
  anchor: Anchor
  at: number
}

export interface Bookmark {
  id: string
  anchor: Anchor
  label: string
  at: number
}

const PREFIX = "codex.reader.v1"

function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key)
    return raw === null ? null : JSON.parse(raw)
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* private mode or full quota: reading position is a convenience, never an error */
  }
}

export function parsePosition(raw: unknown): StoredPosition | null {
  if (typeof raw !== "object" || raw === null) return null
  const r = raw as Record<string, unknown>
  const anchor = parseAnchor(r.anchor)
  return anchor ? { anchor, at: isNum(r.at) ? r.at : 0 } : null
}

export function parseBookmarks(raw: unknown): Bookmark[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item): Bookmark[] => {
    if (typeof item !== "object" || item === null) return []
    const r = item as Record<string, unknown>
    const anchor = parseAnchor(r.anchor)
    if (!anchor || typeof r.id !== "string") return []
    return [{ id: r.id, anchor, label: typeof r.label === "string" ? r.label.slice(0, 120) : "", at: isNum(r.at) ? r.at : 0 }]
  })
}

export const readerStore = {
  loadPrefs: (fallback: ReaderPrefs): ReaderPrefs => parsePrefs(readJson(`${PREFIX}.prefs`), fallback),
  savePrefs: (prefs: ReaderPrefs) => writeJson(`${PREFIX}.prefs`, prefs),
  loadPosition: (fileId: string) => parsePosition(readJson(`${PREFIX}.pos.${fileId}`)),
  savePosition: (fileId: string, position: StoredPosition) => writeJson(`${PREFIX}.pos.${fileId}`, position),
  loadBookmarks: (fileId: string) => parseBookmarks(readJson(`${PREFIX}.bm.${fileId}`)),
  saveBookmarks: (fileId: string, list: Bookmark[]) => writeJson(`${PREFIX}.bm.${fileId}`, list),
  loadLastFile: (bookId: string): string | null => {
    const v = readJson(`${PREFIX}.file.${bookId}`)
    return typeof v === "string" ? v : null
  },
  saveLastFile: (bookId: string, fileId: string) => writeJson(`${PREFIX}.file.${bookId}`, fileId),
}

/** Bookmarks whose anchor falls on `page`, given how the open document resolves anchors to pages. */
export function bookmarksOnPage(list: readonly Bookmark[], page: number, pageOf: (a: Anchor) => number): Bookmark[] {
  return list.filter((b) => pageOf(b.anchor) === page)
}

/** Add a bookmark for the page, or remove those already on it. */
export function toggleBookmark(list: readonly Bookmark[], page: number, anchor: Anchor, label: string, pageOf: (a: Anchor) => number, now = Date.now()): Bookmark[] {
  const here = bookmarksOnPage(list, page, pageOf)
  if (here.length > 0) return list.filter((b) => !here.includes(b))
  return [...list, { id: `${now}-${Math.round(Math.random() * 1e6)}`, anchor, label, at: now }]
}
