/**
 * Mock semantic layer: how each catalog dimension / measure derives from a fixture book. Keys, labels and
 * operators come from the real backend's catalog snapshot (`snapshots/catalog.json`); this file only supplies
 * behaviour, mirroring `backend/.../services/analytics/catalog.py` closely enough for UI work.
 */
import type { Book } from "../../src/lib/api/schemas"

export type Raw = string | number | boolean | null
export const DAY_MS = 86_400_000

export const isoDay = (iso: string | null): string | null => (iso ? iso.slice(0, 10) : null)
const yearOf = (b: Book): number | null => Number((b.published_date ?? "").slice(0, 4)) || null
const weekday = (iso: string | null): number | null => (iso ? ((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1 : null)
const month = (iso: string | null): number | null => (iso ? Number(iso.slice(5, 7)) : null)

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

export interface DimensionDef {
  key: string
  /** Raw filterable values of a book (several = multi-value fan-out). */
  raw: (b: Book) => Raw[]
  /** Bucket width for numeric dimensions. */
  step?: number
  /** Fixed label vocabulary for enum-like dimensions (gap fill + order). */
  domain?: string[]
}

const one = (v: Raw): Raw[] => [v]
const price = (b: Book): number | null => (b.buy_price ?? null) as number | null
const enumOf = (values: string[], get: (b: Book) => string | null) => ({ raw: (b: Book) => one(get(b)), domain: values })

export const DIMENSION_DEFS: DimensionDef[] = [
  { key: "author", raw: (b) => b.authors },
  { key: "category", raw: (b) => b.categories },
  { key: "tag", raw: (b) => b.tags },
  { key: "series", raw: (b) => one(b.series_name) },
  { key: "publisher", raw: (b) => one(b.publisher) },
  { key: "language", raw: (b) => one(b.language) },
  { key: "location", raw: (b) => one(b.location) },
  { key: "shop", raw: (b) => one(b.bought_at) },
  { key: "binding", ...enumOf(["hardcover", "paperback", "ebook", "audiobook", "other"], (b) => b.binding) },
  { key: "rarity", ...enumOf(["common", "uncommon", "rare", "very_rare", "legendary"], (b) => b.rarity) },
  { key: "condition", ...enumOf(["mint", "near_mint", "very_good", "good", "fair", "poor"], (b) => b.condition) },
  { key: "read_status", ...enumOf(["unread", "reading", "read", "abandoned"], (b) => b.read_status) },
  { key: "rating", raw: (b) => one(b.rating), step: 0.5 },
  { key: "pages", raw: (b) => one(b.page_count), step: 200 },
  { key: "price", raw: (b) => one(price(b)), step: 10 },
  { key: "published_year", raw: (b) => one(yearOf(b)) },
  { key: "published_decade", raw: (b) => one(yearOf(b) === null ? null : Math.floor((yearOf(b) as number) / 10) * 10) },
  { key: "added_at", raw: (b) => one(isoDay(b.created_at)) },
  { key: "bought_at", raw: (b) => one(isoDay(b.buy_date)) },
  { key: "started_at", raw: (b) => one(isoDay(b.started_date)) },
  { key: "finished_at", raw: (b) => one(isoDay(b.read_date)) },
  { key: "added_weekday", raw: (b) => one(weekday(isoDay(b.created_at))), domain: WEEKDAYS },
  { key: "added_month", raw: (b) => one(month(isoDay(b.created_at))), domain: MONTHS },
  { key: "finished_month", raw: (b) => one(month(isoDay(b.read_date))), domain: MONTHS },
  { key: "finished_weekday", raw: (b) => one(weekday(isoDay(b.read_date))), domain: WEEKDAYS },
  { key: "signed", raw: (b) => one(b.is_signed) },
  { key: "first_edition", raw: (b) => one(b.is_first_edition) },
  { key: "has_cover", raw: (b) => one(b.cover_image_id !== null) },
  { key: "has_file", raw: (b) => one(b.has_file) },
  { key: "has_barcode", raw: (b) => one(b.barcode !== null) },
]

const text = (value: string | null | undefined): Raw[] => one(value ?? null)

/** Filter-only fields. */
export const EXTRA_FIELD_DEFS: Record<string, (b: Book) => Raw[]> = {
  q: (b) => [[b.title, b.subtitle, ...b.authors, ...b.tags, ...b.categories, b.summary].filter(Boolean).join(" ")],
  id: (b) => [b.id],
  title: (b) => [b.title],
  subtitle: (b) => text(b.subtitle),
  summary: (b) => text(b.summary),
  barcode: (b) => text(b.barcode),
  isbn10: (b) => text(b.isbn10),
  edition: (b) => text(b.edition),
  series_index: (b) => one((b.series_index ?? null) as number | null),
  live_price: (b) => one((b.live_price ?? null) as number | null),
  metadata_source: (b) => text(b.metadata_source),
  lent_to: (b) => text(b.lent_to),
}

export const DIM = new Map(DIMENSION_DEFS.map((d) => [d.key, d]))

/* ------------------------------------------------------------------ measures */

const sum = (xs: number[]) => xs.reduce((a, c) => a + c, 0)
const nums = (xs: (number | null | undefined)[]) => xs.filter((x): x is number => typeof x === "number")
const round = (n: number, digits = 4) => Math.round(n * 10 ** digits) / 10 ** digits
const avg = (xs: number[]) => (xs.length ? round(sum(xs) / xs.length) : null)
const pct = (part: number, whole: number) => (whole ? round((part / whole) * 100, 2) : null)
const distinct = (xs: (string | null | undefined)[]) => new Set(xs.filter(Boolean)).size
const spent = (bs: Book[]) => sum(nums(bs.map((b) => b.buy_price)))
const live = (bs: Book[]) => sum(nums(bs.map((b) => b.live_price ?? b.buy_price)))
const finished = (b: Book) => b.read_status === "read"
const RARE = ["rare", "very_rare", "legendary"]

function daysToFinish(bs: Book[]): number | null {
  const spans = bs.flatMap((b) => (b.started_date && b.read_date ? [(Date.parse(b.read_date) - Date.parse(b.started_date)) / DAY_MS] : []))
  return avg(spans)
}

export const MEASURE_FNS: Record<string, (bs: Book[]) => number | null> = {
  books: (bs) => bs.length,
  pages: (bs) => sum(nums(bs.map((b) => b.page_count))),
  authors_distinct: (bs) => distinct(bs.flatMap((b) => b.authors)),
  series_distinct: (bs) => distinct(bs.map((b) => b.series_name)),
  publishers_distinct: (bs) => distinct(bs.map((b) => b.publisher)),
  languages_distinct: (bs) => distinct(bs.map((b) => b.language)),
  avg_rating: (bs) => avg(nums(bs.map((b) => b.rating))),
  rated_books: (bs) => nums(bs.map((b) => b.rating)).length,
  avg_pages: (bs) => avg(nums(bs.map((b) => b.page_count))),
  spent: (bs) => round(spent(bs), 2),
  avg_price: (bs) => avg(nums(bs.map((b) => b.buy_price))),
  live_value: (bs) => round(live(bs), 2),
  value_delta: (bs) => round(live(bs) - spent(bs), 2),
  value_delta_pct: (bs) => pct(live(bs) - spent(bs), spent(bs)),
  read_pct: (bs) => pct(bs.filter(finished).length, bs.length),
  completion_rate: (bs) => pct(bs.filter(finished).length, bs.filter((b) => finished(b) || b.read_status === "abandoned").length),
  books_read: (bs) => bs.filter(finished).length,
  unread_books: (bs) => bs.filter((b) => b.read_status === "unread").length,
  pages_read: (bs) => sum(nums(bs.filter(finished).map((b) => b.page_count))),
  avg_days_to_finish: daysToFinish,
  files: (bs) => sum(bs.map((b) => b.files.length)),
  books_with_files: (bs) => bs.filter((b) => b.has_file).length,
  signed: (bs) => bs.filter((b) => b.is_signed).length,
  first_editions: (bs) => bs.filter((b) => b.is_first_edition).length,
  rare_books: (bs) => bs.filter((b) => RARE.includes(String(b.rarity))).length,
}
