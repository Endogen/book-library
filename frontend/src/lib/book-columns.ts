/**
 * The catalogue of list-view columns: ONE definition shared by the list view and the Settings column picker.
 * Keys are stored in `settings.ui.columns` (backend: a list of strings), in display order.
 * Most columns map to a field of `BookSummary`; the few that only exist on the full book are fetched
 * lazily for the visible rows by the list view (see `features/collection/views/list/columns.ts`).
 */
export interface BookColumn {
  key: string
  label: string
  group: "Identity" | "Publication" | "Collection" | "Reading" | "Collector" | "Live" | "Record"
  /** Right-align numeric columns. */
  numeric?: boolean
  /** The backend hides this from visitors (they would only ever see an empty cell). */
  ownerOnly?: boolean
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
  { key: "has_file", label: "Digital copy", group: "Collection", ownerOnly: true },
  { key: "rating", label: "Rating", group: "Reading", numeric: true },
  { key: "read_status", label: "Reading status", group: "Reading" },
  { key: "isbn10", label: "ISBN-10", group: "Identity" },
  { key: "series_name", label: "Series", group: "Identity" },
  { key: "series_index", label: "Volume", group: "Identity", numeric: true },
  { key: "publisher", label: "Publisher", group: "Publication" },
  { key: "language", label: "Language", group: "Publication" },
  { key: "edition", label: "Edition", group: "Publication" },
  { key: "dimensions", label: "Size", group: "Publication", numeric: true },
  { key: "summary", label: "Summary", group: "Publication" },
  { key: "started_date", label: "Started", group: "Reading" },
  { key: "read_date", label: "Finished", group: "Reading" },
  { key: "condition", label: "Condition", group: "Collector" },
  { key: "is_signed", label: "Signed", group: "Collector" },
  { key: "is_first_edition", label: "First edition", group: "Collector" },
  { key: "buy_price", label: "Paid", group: "Collector", numeric: true, ownerOnly: true },
  { key: "buy_date", label: "Bought on", group: "Collector", ownerOnly: true },
  { key: "bought_at", label: "Bought at", group: "Collector", ownerOnly: true },
  { key: "location", label: "Location", group: "Collector", ownerOnly: true },
  { key: "lent_to", label: "Lent to", group: "Collector", ownerOnly: true },
  { key: "notes", label: "Notes", group: "Collector", ownerOnly: true },
  { key: "live_price", label: "Market price", group: "Live", numeric: true },
  { key: "value_delta", label: "Value change", group: "Live", numeric: true, ownerOnly: true },
  { key: "live_availability", label: "Availability", group: "Live" },
  { key: "live_source", label: "Price source", group: "Live" },
  { key: "live_url", label: "Price link", group: "Live" },
  { key: "live_checked_at", label: "Price checked", group: "Live" },
  { key: "created_at", label: "Added", group: "Record" },
  { key: "updated_at", label: "Updated", group: "Record" },
  { key: "metadata_source", label: "Metadata source", group: "Record" },
  { key: "spine_color", label: "Spine colour", group: "Record" },
]

/** What the backend ships as the default `ui.columns`. */
export const DEFAULT_COLUMNS: readonly string[] = ["cover", "title", "authors", "published_date", "page_count", "rating", "read_status", "tags"]

const KNOWN = new Set(BOOK_COLUMNS.map((c) => c.key))

/** The columns a viewer may pick from: a visitor is not offered what the backend withholds from them. */
export function offeredColumns(authenticated: boolean): readonly BookColumn[] {
  return authenticated ? BOOK_COLUMNS : BOOK_COLUMNS.filter((c) => !c.ownerOnly)
}

/** `keys` without the columns this viewer cannot have, order kept. */
export function columnsFor(authenticated: boolean, keys: readonly string[]): string[] {
  const allowed = new Set(offeredColumns(authenticated).map((c) => c.key))
  return keys.filter((k) => allowed.has(k))
}

export function columnByKey(key: string): BookColumn | undefined {
  return BOOK_COLUMNS.find((c) => c.key === key)
}

/** Drops unknown and repeated keys, keeps order; an empty result falls back to the defaults (a list needs a title). */
export function normaliseColumns(keys: readonly string[]): string[] {
  const clean = [...new Set(keys)].filter((k) => KNOWN.has(k))
  return clean.length > 0 ? clean : [...DEFAULT_COLUMNS]
}
