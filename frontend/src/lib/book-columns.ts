/**
 * The catalogue of list-view columns: ONE definition shared by the list view and the Settings column picker.
 * Keys are stored in `settings.ui.columns` (backend: a list of strings), in display order.
 * Every column maps to a field of `BookSummary`, so the list never needs a second request per row.
 */
export interface BookColumn {
  key: string
  label: string
  group: "Identity" | "Publication" | "Collection" | "Reading"
  /** Right-align numeric columns. */
  numeric?: boolean
}

export const BOOK_COLUMNS: readonly BookColumn[] = [
  { key: "cover", label: "Cover", group: "Identity" },
  { key: "title", label: "Title", group: "Identity" },
  { key: "subtitle", label: "Subtitle", group: "Identity" },
  { key: "authors", label: "Authors", group: "Identity" },
  { key: "barcode", label: "Barcode (EAN-13)", group: "Identity" },
  { key: "published_date", label: "Published", group: "Publication" },
  { key: "page_count", label: "Pages", group: "Publication", numeric: true },
  { key: "binding", label: "Binding", group: "Publication" },
  { key: "categories", label: "Categories", group: "Collection" },
  { key: "tags", label: "Tags", group: "Collection" },
  { key: "rarity", label: "Rarity", group: "Collection" },
  { key: "has_file", label: "Digital copy", group: "Collection" },
  { key: "rating", label: "Rating", group: "Reading", numeric: true },
  { key: "read_status", label: "Reading status", group: "Reading" },
]

/** What the backend ships as the default `ui.columns`. */
export const DEFAULT_COLUMNS: readonly string[] = ["cover", "title", "authors", "published_date", "page_count", "rating", "read_status", "tags"]

const KNOWN = new Set(BOOK_COLUMNS.map((c) => c.key))

export function columnByKey(key: string): BookColumn | undefined {
  return BOOK_COLUMNS.find((c) => c.key === key)
}

/** Drops unknown and repeated keys, keeps order; an empty result falls back to the defaults (a list needs a title). */
export function normaliseColumns(keys: readonly string[]): string[] {
  const clean = [...new Set(keys)].filter((k) => KNOWN.has(k))
  return clean.length > 0 ? clean : [...DEFAULT_COLUMNS]
}
