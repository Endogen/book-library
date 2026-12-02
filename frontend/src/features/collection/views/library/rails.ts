import type { BookSummary } from "@/lib/api/schemas"
import { GROUP_MODES, NONE_KEY, groupBooks, type BookGroup, type GroupMode } from "../grouping"

/** Rails offer the smart editorial shelves first, then the same groupings as the bookcase. */
export type GroupedRailMode = Exclude<GroupMode, "none">
export type RailMode = "smart" | GroupedRailMode
export const RAIL_MODES: readonly RailMode[] = ["smart", ...GROUP_MODES.filter((m): m is GroupedRailMode => m !== "none")]
export const RAIL_LABELS: Record<RailMode, string> = { smart: "Smart", author: "Author", category: "Category", series: "Series", status: "Status" }

export interface Rail extends BookGroup {
  /** Books in the whole set: a curated rail shows only a slice of them. */
  total: number
}

const SMART_LIMIT = 24
const MIN_GROUP = 2

const added = (b: BookSummary) => b.created_at ?? ""

function slice(key: string, label: string, books: BookSummary[], limit = SMART_LIMIT): Rail | null {
  return books.length ? { key, label, books: books.slice(0, limit), total: books.length } : null
}

/** Folds groups with fewer than two books into one trailing rail so the page is not a column of single covers. */
export function mergeSmallGroups(groups: BookGroup[], label: string): BookGroup[] {
  const small = groups.filter((g) => g.books.length < MIN_GROUP && g.key !== NONE_KEY)
  if (small.length < 2) return groups
  const kept = groups.filter((g) => !small.includes(g))
  const tail = kept.filter((g) => g.key === NONE_KEY)
  return [...kept.filter((g) => g.key !== NONE_KEY), { key: "~other", label, books: small.flatMap((g) => g.books) }, ...tail]
}

function withTotals(groups: BookGroup[]): Rail[] {
  return groups.map((g) => ({ ...g, total: g.books.length }))
}

/** Currently reading, recently added, unread, top rated, then every category. */
function smartRails(books: readonly BookSummary[]): Rail[] {
  const byNewest = [...books].sort((a, b) => added(b).localeCompare(added(a)))
  const topRated = books.filter((b) => (b.rating ?? 0) >= 4.5).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
  const curated = [
    slice("reading", "Currently reading", books.filter((b) => b.read_status === "reading")),
    slice("recent", "Recently added", byNewest),
    slice("unread", "Waiting to be read", books.filter((b) => b.read_status === "unread")),
    slice("top", "Top rated", topRated),
  ]
  const categories = withTotals(mergeSmallGroups(groupBooks(books, "category"), "Other categories"))
  return [...curated.filter((r): r is Rail => r !== null), ...categories]
}

export function buildRails(books: readonly BookSummary[], mode: RailMode): Rail[] {
  if (mode === "smart") return smartRails(books)
  const groups = groupBooks(books, mode)
  return withTotals(mode === "author" ? mergeSmallGroups(groups, "Other authors") : groups)
}
