import type { BookSummary } from "@/lib/api/schemas"
import { humanize } from "@/lib/filters/codec"

/** How the shelf and library views section the loaded books. */
export const GROUP_MODES = ["none", "author", "category", "series", "status"] as const
export type GroupMode = (typeof GROUP_MODES)[number]

export const GROUP_LABELS: Record<GroupMode, string> = {
  none: "No grouping",
  author: "Author",
  category: "Category",
  series: "Series",
  status: "Reading status",
}

export interface BookGroup {
  key: string
  label: string
  books: BookSummary[]
}

const STATUS_ORDER = ["reading", "unread", "read", "abandoned"] as const
export const NONE_KEY = "~none"

function keyOf(book: BookSummary, mode: GroupMode): string | null {
  switch (mode) {
    case "author":
      return book.authors[0] ?? null
    case "category":
      return book.categories[0] ?? null
    case "series":
      return book.series_name
    case "status":
      return book.read_status
    case "none":
      return "all"
  }
}

function labelFor(key: string, mode: GroupMode): string {
  if (key === NONE_KEY) return mode === "series" ? "Standalone" : mode === "author" ? "Unknown author" : "Uncategorised"
  return mode === "status" ? humanize(key) : key
}

function compareKeys(mode: GroupMode) {
  return (a: string, b: string) => {
    if (a === NONE_KEY) return 1
    if (b === NONE_KEY) return -1
    if (mode === "status") return STATUS_ORDER.indexOf(a as never) - STATUS_ORDER.indexOf(b as never)
    return a.localeCompare(b, undefined, { sensitivity: "base" })
  }
}

function sortInSeries(books: BookSummary[]): BookSummary[] {
  return [...books].sort((a, b) => (a.series_index ?? 0) - (b.series_index ?? 0))
}

/**
 * Splits books into labelled groups. Each book lands in exactly one group (its first
 * author / category), the input order is kept inside a group, series volumes run in
 * reading order, and books without the grouping field collect in a final group.
 */
export function groupBooks(books: readonly BookSummary[], mode: GroupMode): BookGroup[] {
  if (mode === "none") return [{ key: "all", label: "", books: [...books] }]
  const buckets = new Map<string, BookSummary[]>()
  for (const book of books) {
    const key = keyOf(book, mode) ?? NONE_KEY
    const bucket = buckets.get(key)
    if (bucket) bucket.push(book)
    else buckets.set(key, [book])
  }
  return [...buckets.keys()]
    .sort(compareKeys(mode))
    .map((key) => ({
      key,
      label: labelFor(key, mode),
      books: mode === "series" && key !== NONE_KEY ? sortInSeries(buckets.get(key) ?? []) : (buckets.get(key) ?? []),
    }))
}
