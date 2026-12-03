import type { Book, BookSummary } from "@/lib/api/schemas"
import { formatDimensions } from "@/lib/dimensions"
import { formatCurrency } from "@/lib/format"
import type { SortKey } from "@/lib/filters/codec"
import { humanize } from "@/lib/filters/codec"

/** A list row: the summary the list endpoint returns, plus whatever of the full book has been fetched. */
export type ListRow = BookSummary & Partial<Book>

/** Layout facts per column; labels and groups live in the shared catalogue (`@/lib/book-columns`). */
export interface ColumnSpec {
  width: number
  min: number
  /** Server-side `sort` parameter this column maps to; absent = not sortable. */
  sort?: SortKey
  /** First sort click goes descending (numbers, dates: biggest/newest first). */
  descFirst?: boolean
  right?: boolean
  /** Not in the list payload: fetched per visible row. */
  detail?: boolean
  /** Cannot be resized (the cover is a fixed thumbnail). */
  fixed?: boolean
}

const text = (width: number, extra: Partial<ColumnSpec> = {}): ColumnSpec => ({ width, min: 72, ...extra })

export const COLUMN_SPECS: Record<string, ColumnSpec> = {
  cover: { width: 72, min: 72, fixed: true },
  title: text(280, { min: 140, sort: "title" }),
  subtitle: text(220),
  authors: text(200, { sort: "author" }),
  barcode: text(170),
  isbn10: text(120, { detail: true }),
  series_name: text(180),
  series_index: text(80, { right: true }),
  published_date: text(130, { sort: "published", descFirst: true }),
  page_count: text(90, { right: true, sort: "pages", descFirst: true }),
  binding: text(110),
  publisher: text(160),
  language: text(100),
  edition: text(120, { detail: true }),
  dimensions: text(130, { right: true }),
  summary: text(320, { min: 160, detail: true }),
  categories: text(200),
  tags: text(220),
  rarity: text(130, { min: 130, sort: "rarity", descFirst: true }),
  has_file: text(130),
  rating: text(130, { min: 96, sort: "rating", descFirst: true }),
  read_status: text(150),
  started_date: text(110, { detail: true }),
  read_date: text(110, { detail: true }),
  condition: text(120),
  is_signed: text(90),
  is_first_edition: text(140),
  buy_price: text(100, { right: true, sort: "price", descFirst: true }),
  buy_date: text(110, { detail: true }),
  bought_at: text(150, { detail: true }),
  location: text(130, { detail: true }),
  lent_to: text(130, { detail: true }),
  notes: text(260, { min: 140, detail: true }),
  live_price: text(130, { right: true }),
  value_delta: text(130, { right: true }),
  live_availability: text(130, { detail: true }),
  live_source: text(130, { detail: true }),
  live_url: text(140, { detail: true }),
  live_checked_at: text(140, { detail: true }),
  created_at: text(110, { sort: "added", descFirst: true }),
  updated_at: text(110, { detail: true }),
  metadata_source: text(160, { detail: true }),
  spine_color: text(130),
}

export function specFor(key: string): ColumnSpec {
  return COLUMN_SPECS[key] ?? text(120)
}

/** True when any of these columns needs the full book. */
export function needsDetail(keys: readonly string[]): boolean {
  return keys.some((k) => COLUMN_SPECS[k]?.detail)
}

/* ---------------------------------------------------------------- formatting */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** Dates arrive as ISO timestamps, `YYYY-MM-DD`, or the partial `YYYY` / `YYYY-MM` of publication dates. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return "—"
  const match = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(value)
  if (!match) return value
  const [, year, month, day] = match
  if (!month) return year
  const name = MONTHS[Number(month) - 1] ?? month
  return day ? `${Number(day)} ${name} ${year}` : `${name} ${year}`
}

/** Market price against what was paid, as a signed percentage. Null when either price is missing or zero. */
export function valueDelta(row: Pick<BookSummary, "buy_price" | "live_price">): number | null {
  if (row.buy_price === null || row.live_price === null || row.buy_price === 0) return null
  return (row.live_price - row.buy_price) / row.buy_price
}

export function formatDelta(delta: number | null): string {
  if (delta === null) return "—"
  const pct = Math.round(delta * 1000) / 10
  return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`
}

export function price(value: number | null, currency: string | null, locale: string): string {
  return formatCurrency(value, currency, locale)
}

/* --------------------------------------------------------------- plain values */

const yesNo = (v: boolean | undefined) => (v ? "yes" : "no")
const list = (v: readonly string[]) => v.join("; ")
const orEmpty = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v))

type Scalar = string | number | null | undefined

function isScalar(value: unknown): value is Scalar {
  return value === null || value === undefined || typeof value === "string" || typeof value === "number"
}

/** A row field by column key, when it is a plain value; anything else (lists, flags, objects) has its own getter. */
function scalarField(row: ListRow, key: string): Scalar {
  const value: unknown = Reflect.get(row, key)
  return isScalar(value) ? value : undefined
}

type Getter = (row: ListRow, locale: string) => string

const GETTERS: Record<string, Getter> = {
  cover: () => "",
  authors: (r) => list(r.authors),
  categories: (r) => list(r.categories),
  tags: (r) => list(r.tags),
  rarity: (r) => (r.rarity ? humanize(r.rarity) : ""),
  read_status: (r) => (r.read_status ? humanize(r.read_status) : ""),
  condition: (r) => (r.condition ? humanize(r.condition) : ""),
  binding: (r) => (r.binding ? humanize(r.binding) : ""),
  live_availability: (r) => (r.live_availability ? humanize(r.live_availability) : ""),
  has_file: (r) => yesNo(r.has_file),
  is_signed: (r) => yesNo(r.is_signed),
  is_first_edition: (r) => yesNo(r.is_first_edition),
  dimensions: (r) => (r.dimensions ? formatDimensions(r.dimensions, "cm") : ""),
  buy_price: (r, l) => (r.buy_price === null ? "" : price(r.buy_price, r.buy_currency, l)),
  live_price: (r, l) => (r.live_price === null ? "" : price(r.live_price, r.live_currency, l)),
  value_delta: (r) => (valueDelta(r) === null ? "" : formatDelta(valueDelta(r))),
  published_date: (r) => orEmpty(r.published_date),
  created_at: (r) => orEmpty(r.created_at),
}

/** The text value of a cell: what the CSV export writes and what screen readers can fall back to. */
export function plainValue(key: string, row: ListRow, locale = "en"): string {
  const getter = GETTERS[key]
  if (getter) return getter(row, locale)
  return orEmpty(scalarField(row, key))
}
