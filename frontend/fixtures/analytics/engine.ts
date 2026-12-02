/**
 * A small, honest implementation of the analytics query engine over fixture books: just enough
 * semantic layer (measures + dimensions + nested filters + compare) for UI work without the backend.
 * Mirrors ARCHITECTURE section 5 "Analytics platform"; the real engine lives in the backend.
 */
import type { Book } from "../../src/lib/api/schemas"
import {
  isGroup,
  type AnalyticsQuery,
  type DateRange,
  type FilterCondition,
  type FilterGroup,
  type FilterNode,
} from "../../src/lib/api/schemas/analytics.ts"

type Raw = string | number | boolean | null
type Row = Record<string, unknown>

/** A 422-worthy problem with a query. (No parameter properties: Node strips types, it does not transform them.) */
export class QueryError extends Error {
  details: Record<string, unknown>
  constructor(message: string, details: Record<string, unknown> = {}) {
    super(message)
    this.details = details
  }
}

/* ---------------------------------------------------------------- dimensions */

interface DimensionDef {
  key: string
  label: string
  type: "categorical" | "numeric" | "temporal" | "multi_value"
  buckets?: number[]
  /** Raw values of a book (several = multi-value fan-out). */
  raw: (b: Book) => Raw[]
}

const year = (b: Book) => Number((b.published_date ?? "").slice(0, 4)) || null
const one = (v: Raw) => [v]
const price = (b: Book) => (b.buy_price ?? b.live_price ?? null) as number | null
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : null)

const DIMENSIONS: DimensionDef[] = [
  { key: "author", label: "Author", type: "multi_value", raw: (b) => b.authors },
  { key: "category", label: "Category", type: "multi_value", raw: (b) => b.categories },
  { key: "tag", label: "Tag", type: "multi_value", raw: (b) => b.tags },
  { key: "series", label: "Series", type: "categorical", raw: (b) => one(b.series_name) },
  { key: "publisher", label: "Publisher", type: "categorical", raw: (b) => one(b.publisher) },
  { key: "language", label: "Language", type: "categorical", raw: (b) => one(b.language) },
  { key: "binding", label: "Binding", type: "categorical", raw: (b) => one(b.binding) },
  { key: "rarity", label: "Rarity", type: "categorical", raw: (b) => one(b.rarity) },
  { key: "condition", label: "Condition", type: "categorical", raw: (b) => one(b.condition) },
  { key: "read_status", label: "Reading status", type: "categorical", raw: (b) => one(b.read_status) },
  { key: "rating", label: "Rating", type: "numeric", buckets: [1, 2, 3, 4, 5], raw: (b) => one(b.rating) },
  { key: "pages", label: "Pages", type: "numeric", buckets: [0, 200, 400, 600], raw: (b) => one(b.page_count) },
  { key: "price", label: "Price", type: "numeric", buckets: [0, 10, 20, 40], raw: (b) => one(price(b)) },
  { key: "published_year", label: "Year published", type: "numeric", raw: (b) => one(year(b)) },
  { key: "published_decade", label: "Decade published", type: "categorical", raw: (b) => one(year(b) === null ? null : `${Math.floor((year(b) as number) / 10) * 10}s`) },
  { key: "added_at", label: "Added", type: "temporal", raw: (b) => one(day(b.created_at)) },
  { key: "bought_at", label: "Bought", type: "temporal", raw: (b) => one(day(b.buy_date)) },
  { key: "started_at", label: "Started reading", type: "temporal", raw: (b) => one(day(b.started_date)) },
  { key: "finished_at", label: "Finished reading", type: "temporal", raw: (b) => one(day(b.read_date)) },
  { key: "location", label: "Location", type: "categorical", raw: (b) => one(b.location) },
  { key: "signed", label: "Signed", type: "categorical", raw: (b) => one(b.is_signed) },
  { key: "first_edition", label: "First edition", type: "categorical", raw: (b) => one(b.is_first_edition) },
  { key: "has_cover", label: "Has cover", type: "categorical", raw: (b) => one(b.cover_image_id !== null) },
  { key: "has_file", label: "Has digital copy", type: "categorical", raw: (b) => one(b.has_file) },
  { key: "has_barcode", label: "Has barcode", type: "categorical", raw: (b) => one(b.barcode !== null) },
]

const DIM = new Map(DIMENSIONS.map((d) => [d.key, d]))
/** Filter-only fields that are not dimensions. */
const EXTRA_FIELDS: Record<string, (b: Book) => Raw[]> = { title: (b) => [b.title] }

/* ------------------------------------------------------------------ measures */

const sum = (xs: number[]) => xs.reduce((a, c) => a + c, 0)
const nums = (xs: (number | null)[]) => xs.filter((x): x is number => x !== null)
const avg = (xs: number[]) => (xs.length ? Math.round((sum(xs) / xs.length) * 100) / 100 : null)
const round2 = (n: number) => Math.round(n * 100) / 100
const pct = (part: number, whole: number) => (whole ? round2((part / whole) * 100) : null)

const spent = (bs: Book[]) => sum(nums(bs.map((b) => b.buy_price)))
const liveValue = (bs: Book[]) => sum(nums(bs.map((b) => b.live_price ?? b.buy_price)))

interface MeasureDef {
  key: string
  label: string
  description: string
  unit: string | null
  format: "integer" | "decimal" | "currency" | "percent"
  compute: (books: Book[]) => number | null
}

const MEASURES: MeasureDef[] = [
  { key: "books", label: "Books", description: "Number of books", unit: "count", format: "integer", compute: (bs) => bs.length },
  { key: "pages", label: "Pages", description: "Total pages", unit: "pages", format: "integer", compute: (bs) => sum(nums(bs.map((b) => b.page_count))) },
  { key: "authors_distinct", label: "Authors", description: "Distinct authors", unit: "count", format: "integer", compute: (bs) => new Set(bs.flatMap((b) => b.authors)).size },
  { key: "avg_rating", label: "Average rating", description: "Mean rating of rated books", unit: "stars", format: "decimal", compute: (bs) => avg(nums(bs.map((b) => b.rating))) },
  { key: "avg_pages", label: "Average pages", description: "Mean page count", unit: "pages", format: "integer", compute: (bs) => avg(nums(bs.map((b) => b.page_count))) },
  { key: "spent", label: "Spent", description: "Sum of purchase prices", unit: "EUR", format: "currency", compute: (bs) => round2(spent(bs)) },
  { key: "live_value", label: "Collection value", description: "Sum of current market prices", unit: "EUR", format: "currency", compute: (bs) => round2(liveValue(bs)) },
  { key: "value_delta", label: "Value change", description: "Current value minus purchase price", unit: "EUR", format: "currency", compute: (bs) => round2(liveValue(bs) - spent(bs)) },
  { key: "value_delta_pct", label: "Value change %", description: "Value change relative to spent", unit: "%", format: "percent", compute: (bs) => pct(liveValue(bs) - spent(bs), spent(bs)) },
  { key: "avg_price", label: "Average price", description: "Mean purchase price", unit: "EUR", format: "currency", compute: (bs) => avg(nums(bs.map((b) => b.buy_price))) },
  { key: "read_pct", label: "Read", description: "Share of books marked read", unit: "%", format: "percent", compute: (bs) => pct(bs.filter((b) => b.read_status === "read").length, bs.length) },
  { key: "files", label: "Digital copies", description: "Attached files", unit: "count", format: "integer", compute: (bs) => sum(bs.map((b) => b.files.length)) },
  { key: "pages_read", label: "Pages read", description: "Pages of books marked read", unit: "pages", format: "integer", compute: (bs) => sum(nums(bs.filter((b) => b.read_status === "read").map((b) => b.page_count))) },
  { key: "completion_rate", label: "Completion rate", description: "Read / (read + abandoned)", unit: "%", format: "percent", compute: (bs) => pct(bs.filter((b) => b.read_status === "read").length, bs.filter((b) => b.read_status === "read" || b.read_status === "abandoned").length) },
]

const MEASURE = new Map(MEASURES.map((m) => [m.key, m]))

export function catalog() {
  return {
    measures: MEASURES.map(({ compute: _compute, ...m }) => m),
    dimensions: DIMENSIONS.map(({ raw: _raw, ...d }) => d),
  }
}

/* ------------------------------------------------------------------- filters */

function fieldValues(book: Book, field: string): Raw[] {
  const raw = DIM.get(field)?.raw ?? EXTRA_FIELDS[field]
  if (!raw) throw new QueryError(`Unknown filter field "${field}".`, { valid_fields: [...DIM.keys(), ...Object.keys(EXTRA_FIELDS)] })
  return raw(book)
}

const eq = (a: Raw, b: unknown) => a === b || (a !== null && b !== null && String(a) === String(b))
const num = (v: Raw) => (typeof v === "number" ? v : Number.NaN)

type OpTest = (values: Raw[], value: unknown) => boolean

const some = (test: (v: Raw) => boolean) => (values: Raw[]) => values.some(test)

const OPS: Record<FilterCondition["op"], OpTest> = {
  eq: (vs, value) => vs.some((v) => eq(v, value)),
  neq: (vs, value) => !vs.some((v) => eq(v, value)),
  in: (vs, value) => vs.some((v) => (value as unknown[]).some((w) => eq(v, w))),
  nin: (vs, value) => !vs.some((v) => (value as unknown[]).some((w) => eq(v, w))),
  gt: (vs, value) => some((v) => num(v) > Number(value))(vs),
  gte: (vs, value) => some((v) => num(v) >= Number(value))(vs),
  lt: (vs, value) => some((v) => num(v) < Number(value))(vs),
  lte: (vs, value) => some((v) => num(v) <= Number(value))(vs),
  between: (vs, value) => some((v) => num(v) >= Number((value as unknown[])[0]) && num(v) <= Number((value as unknown[])[1]))(vs),
  contains: (vs, value) => vs.some((v) => String(v ?? "").toLowerCase().includes(String(value).toLowerCase())),
  is_null: (vs) => vs.every((v) => v === null),
  not_null: (vs) => vs.some((v) => v !== null),
}

const matchesCondition = (book: Book, c: FilterCondition) => OPS[c.op](fieldValues(book, c.field), c.value)

function matchesNode(book: Book, node: FilterNode): boolean {
  if (!isGroup(node)) return matchesCondition(book, node)
  const test = (n: FilterNode) => matchesNode(book, n)
  if (node.children.length === 0) return true
  return node.op === "and" ? node.children.every(test) : node.children.some(test)
}

export const filterBooks = (books: Book[], group: FilterGroup): Book[] => books.filter((b) => matchesNode(b, group))

/* --------------------------------------------------------------- date ranges */

const DAY = 86_400_000
const PRESET_DAYS: Record<string, number | null> = { last_30d: 30, last_12m: 365, all: null }

function resolveRange(range: DateRange | undefined, now: Date): { from: number; to: number } | null {
  if (!range || range === "all") return null
  if (range === "ytd") return { from: Date.UTC(now.getUTCFullYear(), 0, 1), to: now.getTime() }
  if (typeof range === "string") return { from: now.getTime() - (PRESET_DAYS[range] ?? 365) * DAY, to: now.getTime() }
  return { from: Date.parse(range.from), to: Date.parse(range.to) + DAY }
}

const inRange = (b: Book, r: { from: number; to: number } | null) => {
  if (!r) return true
  const t = Date.parse(b.created_at ?? "")
  return t >= r.from && t < r.to
}

/* ---------------------------------------------------------------- grouping */

type Grain = NonNullable<AnalyticsQuery["time_grain"]>

function bucketDate(iso: string, grain: Grain): string {
  const [y, m, d] = iso.split("-").map(Number)
  if (grain === "year") return String(y)
  if (grain === "quarter") return `${y}-Q${Math.ceil(m / 3)}`
  if (grain === "month") return `${y}-${String(m).padStart(2, "0")}`
  if (grain === "week") {
    const monday = new Date(Date.UTC(y, m - 1, d))
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7))
    return monday.toISOString().slice(0, 10)
  }
  return iso
}

function bucketNumber(value: number, edges: number[]): string {
  const idx = edges.filter((e) => value >= e).length - 1
  if (idx < 0) return `<${edges[0]}`
  if (idx === edges.length - 1) return `${edges[idx]}+`
  return `${edges[idx]}-${edges[idx + 1] - 1}`
}

const UNKNOWN = "Unknown"

function labelFor(def: DimensionDef, value: Raw, grain: Grain): string | null {
  if (def.type === "temporal") return value === null ? null : bucketDate(String(value), grain)
  if (value === null) return UNKNOWN
  if (def.key === "rating") return String(Math.round(Number(value)))
  if (def.buckets && typeof value === "number") return bucketNumber(value, def.buckets)
  return typeof value === "boolean" ? (value ? "Yes" : "No") : String(value)
}

/** Every combination of dimension labels a book contributes to (multi-value dimensions fan out). */
function bookKeys(book: Book, dims: DimensionDef[], grain: Grain): string[][] {
  let combos: string[][] = [[]]
  for (const def of dims) {
    const raws = def.raw(book)
    const labels = (raws.length ? raws : [null]).map((r) => labelFor(def, r, grain))
    if (labels.includes(null) && def.type === "temporal") return []
    const unique = [...new Set(labels as string[])]
    combos = combos.flatMap((c) => unique.map((l) => [...c, l]))
  }
  return combos
}

function groupBooks(books: Book[], dims: DimensionDef[], grain: Grain): Map<string, { labels: string[]; books: Book[] }> {
  const groups = new Map<string, { labels: string[]; books: Book[] }>()
  for (const book of books) {
    for (const labels of bookKeys(book, dims, grain)) {
      const id = JSON.stringify(labels)
      const g = groups.get(id) ?? { labels, books: [] }
      g.books.push(book)
      groups.set(id, g)
    }
  }
  return groups
}

/* --------------------------------------------------------------------- query */

function lookup<T>(map: Map<string, T>, keys: string[], what: string): T[] {
  return keys.map((k) => {
    const hit = map.get(k)
    if (!hit) throw new QueryError(`Unknown ${what} "${k}".`, { [`valid_${what}s`]: [...map.keys()] })
    return hit
  })
}

const measureValues = (measures: MeasureDef[], books: Book[]): Row => Object.fromEntries(measures.map((m) => [m.key, m.compute(books)]))

function sortRows(rows: Row[], query: AnalyticsQuery, dims: DimensionDef[], measures: MeasureDef[]): Row[] {
  const order = query.sort?.length ? query.sort : measures[0] ? [{ by: measures[0].key, dir: "desc" as const }] : [{ by: dims[0]?.key ?? "", dir: "asc" as const }]
  return [...rows].sort((a, b) => {
    for (const { by, dir } of order) {
      const [x, y] = [a[by] as number | string | null, b[by] as number | string | null]
      if (x === y) continue
      const cmp = (x ?? -Infinity) < (y ?? -Infinity) ? -1 : 1
      return dir === "asc" ? cmp : -cmp
    }
    return 0
  })
}

interface Computed {
  rows: Row[]
  totals: Row
}

function compute(books: Book[], query: AnalyticsQuery, dims: DimensionDef[], measures: MeasureDef[]): Computed {
  const grain = query.time_grain ?? "month"
  const groups = [...groupBooks(books, dims, grain).values()]
  const rows = groups.map((g) => ({ ...Object.fromEntries(dims.map((d, i) => [d.key, g.labels[i]])), ...measureValues(measures, g.books) }))
  return { rows: sortRows(rows, query, dims, measures), totals: measureValues(measures, books) }
}

const columnsOf = (dims: DimensionDef[], measures: MeasureDef[]) => [
  ...dims.map((d) => ({ key: d.key, label: d.label, kind: "dimension" })),
  ...measures.map((m) => ({ key: m.key, label: m.label, kind: "measure" })),
]

function previousWindow(range: { from: number; to: number } | null, mode: NonNullable<AnalyticsQuery["compare"]>, now: Date) {
  const current = range ?? { from: now.getTime() - 365 * DAY, to: now.getTime() }
  const length = current.to - current.from
  const shift = mode === "previous_year" ? 365 * DAY : length
  return { from: current.from - shift, to: current.to - shift }
}

function delta(current: Row, previous: Row, measures: MeasureDef[]): Row {
  return Object.fromEntries(
    measures.map((m) => {
      const [a, b] = [current[m.key] as number | null, previous[m.key] as number | null]
      return [m.key, { abs: a !== null && b !== null ? round2(a - b) : null, pct: a !== null && b ? round2(((a - b) / Math.abs(b)) * 100) : null }]
    }),
  )
}

export function runQuery(allBooks: Book[], query: AnalyticsQuery, now = new Date()) {
  const started = performance.now()
  const dims = lookup(DIM, query.dimensions ?? [], "dimension")
  const measures = lookup(MEASURE, query.measures ?? [], "measure")
  const filter = query.filter ?? { op: "and" as const, children: [] }
  const range = resolveRange(query.date_range, now)
  const scoped = filterBooks(allBooks, filter)
  const current = compute(scoped.filter((b) => inRange(b, range)), query, dims, measures)
  const rows = query.limit ? current.rows.slice(0, query.limit) : current.rows
  const comparison = query.compare
    ? (() => {
        const prev = compute(scoped.filter((b) => inRange(b, previousWindow(range, query.compare!, now))), query, dims, measures)
        return { rows: prev.rows, totals: prev.totals, delta: delta(current.totals, prev.totals, measures) }
      })()
    : undefined
  return {
    columns: columnsOf(dims, measures),
    rows,
    totals: current.totals,
    ...(comparison ? { comparison } : {}),
    meta: { row_count: rows.length, truncated: rows.length < current.rows.length, sql_ms: Math.round((performance.now() - started) * 10) / 10 },
  }
}
