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

/** How a dimension groups (the backend's `groupings.py`): which cells it makes, how they sort, which ones a gap fill invents. */
export type Grouping = "text" | "enum" | "bool" | "bucket" | "temporal" | "part" | "series"
export type LabelStyle = "inclusive" | "range" | "floor"

export interface DimensionDef {
  key: string
  grouping: Grouping
  /** Raw filterable values of a book (several = multi-value fan-out). */
  raw: (b: Book) => Raw[]
  /** enum: the values in natural order; part: the names of the parts (Mon..Sun, Jan..Dec). */
  values?: string[]
  /** bucket: `step` is fixed when given, else sized from the data (never below `minimumStep`). */
  bucket?: { style: LabelStyle; step?: number; minimumStep: number }
  /** series: whole numbers on a grid. `decimal`: the backend computes the value as a NUMERIC, which its JSON writes as a string (so do the drill filters). */
  series?: { step: number; suffix: string; decimal?: boolean }
}

const one = (v: Raw): Raw[] => [v]
const price = (b: Book): number | null => (b.buy_price ?? null) as number | null
/** Blank text counts as missing (the backend's `clean_text`). */
const clean = (v: string | null | undefined): Raw => (v ?? "").trim() || null
const textOf = (key: string, raw: (b: Book) => Raw[]): DimensionDef => ({ key, grouping: "text", raw })
const enumOf = (key: string, values: string[], get: (b: Book) => string | null): DimensionDef => ({ key, grouping: "enum", values, raw: (b) => one(get(b)) })
const flagOf = (key: string, get: (b: Book) => boolean): DimensionDef => ({ key, grouping: "bool", raw: (b) => one(get(b)) })
const whenOf = (key: string, get: (b: Book) => string | null | undefined): DimensionDef => ({ key, grouping: "temporal", raw: (b) => one(isoDay(get(b) ?? null)) })
const partOf = (key: string, names: string[], get: (b: Book) => number | null): DimensionDef => ({ key, grouping: "part", values: names, raw: (b) => one(get(b)) })
const bucketOf = (key: string, raw: (b: Book) => Raw[], bucket: NonNullable<DimensionDef["bucket"]>): DimensionDef => ({ key, grouping: "bucket", raw, bucket })
const seriesOf = (key: string, raw: (b: Book) => Raw[], series: NonNullable<DimensionDef["series"]>): DimensionDef => ({ key, grouping: "series", raw, series })
const clean_all = (xs: string[]): Raw[] => xs.map(clean)

export const DIMENSION_DEFS: DimensionDef[] = [
  textOf("author", (b) => clean_all(b.authors)),
  textOf("category", (b) => clean_all(b.categories)),
  textOf("tag", (b) => clean_all(b.tags)),
  textOf("series", (b) => one(clean(b.series_name))),
  textOf("publisher", (b) => one(clean(b.publisher))),
  textOf("language", (b) => one(clean(b.language))),
  textOf("location", (b) => one(clean(b.location))),
  textOf("shop", (b) => one(clean(b.bought_at))),
  enumOf("binding", ["hardcover", "paperback", "ebook", "audiobook", "other"], (b) => b.binding),
  enumOf("rarity", ["common", "uncommon", "rare", "very_rare", "legendary"], (b) => b.rarity),
  enumOf("condition", ["mint", "near_mint", "very_good", "good", "fair", "poor"], (b) => b.condition),
  enumOf("read_status", ["unread", "reading", "read", "abandoned"], (b) => b.read_status),
  bucketOf("rating", (b) => one(b.rating), { style: "floor", step: 0.5, minimumStep: 1 }),
  bucketOf("pages", (b) => one(b.page_count), { style: "inclusive", minimumStep: 10 }),
  bucketOf("price", (b) => one(price(b)), { style: "range", minimumStep: 1 }),
  seriesOf("published_year", (b) => one(yearOf(b)), { step: 1, suffix: "" }),
  seriesOf("published_decade", (b) => one(yearOf(b) === null ? null : Math.floor((yearOf(b) as number) / 10) * 10), { step: 10, suffix: "s", decimal: true }),
  whenOf("added_at", (b) => b.created_at),
  whenOf("bought_at", (b) => b.buy_date),
  whenOf("started_at", (b) => b.started_date),
  whenOf("finished_at", (b) => b.read_date),
  partOf("added_weekday", WEEKDAYS, (b) => weekday(isoDay(b.created_at))),
  partOf("added_month", MONTHS, (b) => month(isoDay(b.created_at))),
  partOf("finished_month", MONTHS, (b) => month(isoDay(b.read_date))),
  partOf("finished_weekday", WEEKDAYS, (b) => weekday(isoDay(b.read_date))),
  flagOf("signed", (b) => b.is_signed),
  flagOf("first_edition", (b) => b.is_first_edition),
  flagOf("has_cover", (b) => b.cover_image_id !== null),
  flagOf("has_file", (b) => b.has_file),
  flagOf("has_barcode", (b) => b.barcode !== null),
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
const pct = (part: number, whole: number) => (whole ? round((part / whole) * 100) : null)
const distinct = (xs: (string | null | undefined)[]) => new Set(xs.map((x) => (x ?? "").trim()).filter(Boolean)).size
const spent = (bs: Book[]) => sum(nums(bs.map((b) => b.buy_price)))
/** Books that have both prices: the only ones a value change is measured over. */
const priced = (bs: Book[]) => bs.filter((b) => typeof b.live_price === "number" && typeof b.buy_price === "number")
const valueDelta = (bs: Book[]) => sum(priced(bs).map((b) => (b.live_price as number) - (b.buy_price as number)))
const finished = (b: Book) => b.read_status === "read"
const RARE = ["rare", "very_rare", "legendary"]

function daysToFinish(bs: Book[]): number | null {
  const spans = bs.flatMap((b) => (b.started_date && b.read_date && b.read_date >= b.started_date ? [(Date.parse(b.read_date) - Date.parse(b.started_date)) / DAY_MS] : []))
  return avg(spans)
}

const started = (b: Book) => ["read", "reading", "abandoned"].includes(String(b.read_status))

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
  spent: (bs) => round(spent(bs)),
  avg_price: (bs) => avg(nums(bs.map((b) => b.buy_price))),
  live_value: (bs) => round(sum(nums(bs.map((b) => b.live_price)))),
  value_delta: (bs) => round(valueDelta(bs)),
  value_delta_pct: (bs) => pct(valueDelta(bs), sum(priced(bs).map((b) => b.buy_price as number))),
  read_pct: (bs) => pct(bs.filter(finished).length, bs.length),
  completion_rate: (bs) => pct(bs.filter(finished).length, bs.filter(started).length),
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
