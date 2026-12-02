/**
 * A small, honest implementation of the analytics query engine over fixture books, speaking the real wire
 * contract (`columns` objects, parallel `drill`, `comparison.range`, `meta`, agent-friendly 422s). It exists so
 * the UI runs without Postgres; the semantics follow `backend/.../services/analytics` (ARCHITECTURE section 10).
 */
import type { Book } from "../../src/lib/api/schemas"
import {
  type AnalyticsQuery,
  type DateRange,
  type FilterCondition,
  type FilterGroup,
  type TimeGrain,
} from "../../src/lib/api/schemas/analytics.ts"
import catalogSnapshot from "./snapshots/catalog.json" with { type: "json" }
import { filterBooks, filterFieldKeys, filterFields } from "./filters.ts"
import { DAY_MS, DIM, DIMENSION_DEFS, MEASURE_FNS, MONTHS, WEEKDAYS, type DimensionDef, type Raw } from "./semantic.ts"

export { filterBooks }
type Row = Record<string, unknown>
type Cond = FilterCondition

export interface QueryProblem {
  loc: (string | number)[]
  message: string
  type: "catalog"
  valid?: string[]
  suggestion?: string
}

/** A 422-worthy problem with a query. (No parameter properties: Node strips types, it does not transform them.) */
export class QueryError extends Error {
  details: { errors: QueryProblem[] }
  constructor(message: string, errors: QueryProblem[] = []) {
    super(message)
    this.details = { errors }
  }
}

export const catalog = () => catalogSnapshot
const MEASURE_META = new Map(catalogSnapshot.measures.map((m) => [m.key, m]))
const DIM_META = new Map(catalogSnapshot.dimensions.map((d) => [d.key, d]))

/* ---------------------------------------------------------------- validation */

function suggest(bad: string, valid: string[]): string | undefined {
  const lower = bad.toLowerCase()
  return valid.find((v) => v.startsWith(lower.slice(0, 3)) || lower.startsWith(v.slice(0, 3)))
}

function unknownKey(kind: string, key: string, valid: string[], loc: (string | number)[]): QueryProblem {
  const hint = suggest(key, valid)
  return { loc, type: "catalog", valid, message: `unknown ${kind} '${key}' valid ${kind}s: ${valid.join(", ")}`, ...(hint ? { suggestion: hint } : {}) }
}

function checkKeys(query: AnalyticsQuery): QueryProblem[] {
  const errors: QueryProblem[] = []
  const dims = [...DIM_META.keys()]
  const measures = [...MEASURE_META.keys()]
  ;(query.measures ?? []).forEach((m, i) => MEASURE_META.has(m) || errors.push(unknownKey("measure", m, measures, ["measures", i])))
  ;(query.dimensions ?? []).forEach((d, i) => {
    if (!DIM_META.has(d)) errors.push(unknownKey("dimension", d, dims, ["dimensions", i]))
    else if ((query.dimensions ?? []).indexOf(d) !== i) errors.push({ loc: ["dimensions", i], type: "catalog", message: `duplicate dimension '${d}'` })
  })
  const fields = filterFieldKeys()
  filterFields(query.filter ?? { op: "and", children: [] }).forEach(({ field, loc }) => fields.includes(field) || errors.push(unknownKey("field", field, fields, loc)))
  return errors
}

function checkShape(query: AnalyticsQuery): QueryProblem[] {
  const errors: QueryProblem[] = []
  const range = query.date_range
  if (query.compare && (!range || range === "all")) {
    errors.push({ loc: ["compare"], type: "catalog", message: "'compare' needs a date_range other than 'all' (e.g. last_30d, last_12m, ytd or {from,to}) to know which period to compare with" })
  }
  if ((query.dimensions ?? []).length > 3) errors.push({ loc: ["dimensions"], type: "catalog", message: "at most 3 dimensions" })
  const known = new Set([...(query.measures ?? []), ...(query.dimensions ?? [])])
  ;(query.sort ?? []).forEach((s, i) => known.has(s.by) || errors.push(unknownKey("sort key", s.by, [...known], ["sort", i, "by"])))
  return errors
}

function validate(query: AnalyticsQuery) {
  const errors = [...checkKeys(query), ...checkShape(query)]
  if (errors.length) throw new QueryError(`Invalid analytics query: ${errors.map((e) => e.message).join("; ")}`, errors)
}

/* --------------------------------------------------------------- date ranges */

export interface Window {
  from: string
  to: string
}
const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
const addDays = (iso: string, days: number) => toIso(toMs(iso) + days * DAY_MS)

export function resolveRange(range: DateRange | null | undefined, today: string): Window | null {
  if (!range || range === "all") return null
  if (typeof range !== "string") return range
  const [y, m] = today.split("-").map(Number)
  const first = (year: number, month0: number) => toIso(Date.UTC(year, month0, 1))
  const windows: Record<string, Window> = {
    last_30d: { from: addDays(today, -29), to: today },
    last_90d: { from: addDays(today, -89), to: today },
    last_12m: { from: first(y, m - 12), to: today },
    ytd: { from: first(y, 0), to: today },
  }
  return windows[range]
}

function previousWindow(window: Window, mode: "previous_period" | "previous_year"): Window {
  if (mode === "previous_year") {
    const shift = (iso: string) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`
    return { from: shift(window.from), to: shift(window.to) }
  }
  const days = Math.round((toMs(window.to) - toMs(window.from)) / DAY_MS) + 1
  return { from: addDays(window.from, -days), to: addDays(window.from, -1) }
}

/* ---------------------------------------------------------- period arithmetic */

function periodStart(iso: string, grain: TimeGrain): string {
  const [y, m] = iso.split("-").map(Number)
  if (grain === "year") return `${y}-01-01`
  if (grain === "quarter") return `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0")}-01`
  if (grain === "month") return `${iso.slice(0, 7)}-01`
  if (grain === "week") return addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7))
  return iso
}

function nextPeriod(start: string, grain: TimeGrain): string {
  if (grain === "day") return addDays(start, 1)
  if (grain === "week") return addDays(start, 7)
  const [y, m] = start.split("-").map(Number)
  const step = grain === "year" ? 12 : grain === "quarter" ? 3 : 1
  return toIso(Date.UTC(y, m - 1 + step, 1))
}

const periodEnd = (start: string, grain: TimeGrain) => addDays(nextPeriod(start, grain), -1)

function periods(from: string, to: string, grain: TimeGrain): string[] {
  const out: string[] = []
  for (let p = periodStart(from, grain); p <= to && out.length < 1000; p = nextPeriod(p, grain)) out.push(p)
  return out
}

/* ------------------------------------------------------------ dimension cells */

interface Cell {
  label: string
  /** Natural order key. */
  order: number | string
  drill: Cond[]
}
const cond = (field: string, op: Cond["op"], value?: unknown): Cond => ({ field, op, value })
const UNKNOWN = "Unknown"
const unknown = (key: string): Cell => ({ label: UNKNOWN, order: Number.MAX_SAFE_INTEGER, drill: [cond(key, "is_null", null)] })

function bucketCell(def: DimensionDef, v: number): Cell {
  const step = def.step as number
  const lo = Math.floor(v / step) * step
  const label = def.key === "rating" ? lo.toFixed(1) : def.key === "pages" ? `${lo}–${lo + step - 1}` : `${lo}–${lo + step}`
  return { label, order: lo, drill: [cond(def.key, "gte", lo), cond(def.key, "lt", lo + step)] }
}

const isCyclic = (key: string) => key.endsWith("weekday") || key.endsWith("month")

function temporalCell(key: string, value: Raw, grain: TimeGrain): Cell {
  const start = periodStart(String(value), grain)
  return { label: start, order: start, drill: [cond(key, "between", [start, periodEnd(start, grain)])] }
}

function plainCell(def: DimensionDef, value: Raw): Cell {
  const key = def.key
  if (key === "published_decade") return { label: `${value}s`, order: Number(value), drill: [cond(key, "eq", value)] }
  if (isCyclic(key)) return { label: (def.domain as string[])[Number(value) - 1], order: Number(value), drill: [cond(key, "eq", value)] }
  if (typeof value === "boolean") return { label: value ? "Yes" : "No", order: value ? 1 : 0, drill: [cond(key, "eq", value)] }
  const idx = def.domain?.indexOf(String(value)) ?? -1
  return { label: String(value), order: idx >= 0 ? idx : String(value), drill: [cond(key, "eq", value)] }
}

function cellOf(def: DimensionDef, value: Raw, grain: TimeGrain): Cell | null {
  const temporal = DIM_META.get(def.key)?.type === "temporal"
  if (value === null || value === "") return temporal ? null : unknown(def.key)
  if (temporal) return temporalCell(def.key, value, grain)
  return def.step ? bucketCell(def, Number(value)) : plainCell(def, value)
}

interface GroupState {
  cells: Cell[]
  books: Book[]
}

function bookCombos(book: Book, defs: DimensionDef[], grain: TimeGrain): Cell[][] {
  let combos: Cell[][] = [[]]
  for (const def of defs) {
    const raws = def.raw(book)
    const cells = (raws.length ? raws : [null]).map((r) => cellOf(def, r, grain))
    if (cells.includes(null)) return []
    const unique = [...new Map((cells as Cell[]).map((c) => [c.label, c])).values()]
    combos = combos.flatMap((c) => unique.map((cell) => [...c, cell]))
  }
  return combos
}

function temporalDomain(def: DimensionDef, labels: Cell[], grain: TimeGrain, window: Window | null): Cell[] {
  const orders = labels.map((c) => String(c.order)).sort()
  const from = window?.from ?? orders[0]
  const to = window?.to ?? orders.at(-1)
  if (!from || !to) return []
  return periods(from, to, grain).map((p) => cellOf(def, p, grain) as Cell)
}

/** Every label a dimension can take, in natural order, when the engine can enumerate it (gap fill). */
function domainCells(def: DimensionDef, observed: Cell[], grain: TimeGrain, window: Window | null): Cell[] | null {
  const labels = observed.filter((c) => c.label !== UNKNOWN)
  if (DIM_META.get(def.key)?.type === "temporal") return temporalDomain(def, labels, grain, window)
  if (def.domain) return def.domain.map((d, i) => cellOf(def, isCyclic(def.key) ? i + 1 : d, grain) as Cell)
  return def.step && labels.length ? rangeCells(def, labels) : null
}

function rangeCells(def: DimensionDef, labels: Cell[]): Cell[] {
  const orders = labels.map((c) => Number(c.order))
  const step = def.step as number
  const out: Cell[] = []
  for (let lo = Math.min(...orders); lo <= Math.max(...orders) && out.length < 200; lo += step) out.push(bucketCell(def, lo))
  return out
}

/* ------------------------------------------------------------------- grouping */

const measureValues = (keys: string[], books: Book[]): Row => Object.fromEntries(keys.map((k) => [k, MEASURE_FNS[k](books)]))

function defaultSort(defs: DimensionDef[], measures: string[]): { by: string; dir: "asc" | "desc" }[] {
  const natural = defs.length > 0 && defs.every((d) => DIM_META.get(d.key)?.natural_order)
  if (natural) return defs.map((d) => ({ by: d.key, dir: "asc" as const }))
  return measures.length ? [{ by: measures[0], dir: "desc" as const }] : defs.map((d) => ({ by: d.key, dir: "asc" as const }))
}

interface RowOut {
  row: Row
  drill: FilterGroup
  orders: Record<string, number | string>
}

function buildRows(books: Book[], query: AnalyticsQuery, window: Window | null): { rows: RowOut[]; grain: TimeGrain } {
  const grain = query.time_grain ?? "month"
  const defs = (query.dimensions ?? []).map((k) => DIM.get(k) as DimensionDef)
  const measures = query.measures ?? []
  const groups = new Map<string, GroupState>()
  for (const book of books) {
    for (const cells of bookCombos(book, defs, grain)) {
      const id = JSON.stringify(cells.map((c) => c.label))
      const g = groups.get(id) ?? { cells, books: [] }
      g.books.push(book)
      groups.set(id, g)
    }
  }
  if (query.gap_fill !== false && !query.sort?.some((s) => measures.includes(s.by))) fillGaps(groups, defs, grain, window)
  const rows = [...groups.values()].map((g) => ({
    row: { ...Object.fromEntries(defs.map((d, i) => [d.key, g.cells[i].label])), ...measureValues(measures, g.books) },
    drill: { op: "and" as const, children: g.cells.flatMap((c) => c.drill) },
    orders: Object.fromEntries(defs.map((d, i) => [d.key, g.cells[i].order])),
  }))
  return { rows, grain }
}

function fillGaps(groups: Map<string, GroupState>, defs: DimensionDef[], grain: TimeGrain, window: Window | null) {
  if (defs.length === 0) return
  const observed = defs.map((_, i) => [...groups.values()].map((g) => g.cells[i]))
  const domains = defs.map((d, i) => domainCells(d, observed[i], grain, window))
  if (domains.some((d) => d === null) || domains.reduce((n, d) => n * (d as Cell[]).length, 1) > 1000) return
  let combos: Cell[][] = [[]]
  for (const domain of domains as Cell[][]) combos = combos.flatMap((c) => domain.map((cell) => [...c, cell]))
  for (const cells of combos) {
    const id = JSON.stringify(cells.map((c) => c.label))
    if (!groups.has(id)) groups.set(id, { cells, books: [] })
  }
}

function sortRows(rows: RowOut[], query: AnalyticsQuery, defs: string[], measures: string[]): RowOut[] {
  const order = query.sort?.length ? query.sort.map((s) => ({ by: s.by, dir: s.dir ?? (measures.includes(s.by) ? "desc" : "asc") })) : defaultSort(defs.map((d) => DIM.get(d) as DimensionDef), measures)
  const value = (r: RowOut, by: string): number | string => (by in r.orders ? r.orders[by] : ((r.row[by] as number | null) ?? -Infinity))
  return [...rows].sort((a, b) => {
    for (const { by, dir } of order) {
      const [x, y] = [value(a, by), value(b, by)]
      if (x === y) continue
      const cmp = x < y ? -1 : 1
      return dir === "asc" ? cmp : -cmp
    }
    return 0
  })
}

/* -------------------------------------------------------------------- columns */

function columnsOf(query: AnalyticsQuery, grain: TimeGrain) {
  const dims = (query.dimensions ?? []).map((key) => {
    const m = DIM_META.get(key)
    return { key, label: m?.label ?? key, kind: "dimension" as const, type: m?.type ?? "categorical", unit: null, format: null, grain: m?.type === "temporal" ? grain : null }
  })
  const measures = (query.measures ?? []).map((key) => {
    const m = MEASURE_META.get(key)
    return { key, label: m?.label ?? key, kind: "measure" as const, type: "number", unit: m?.unit ?? null, format: m?.format ?? null, grain: null }
  })
  return [...dims, ...measures]
}

/* --------------------------------------------------------------------- query */

function inWindow(book: Book, field: string, window: Window | null): boolean {
  if (!window) return true
  const value = (DIM.get(field)?.raw(book)[0] ?? null) as string | null
  return value !== null && value >= window.from && value <= window.to
}

function delta(current: Row, previous: Row, keys: string[]) {
  return Object.fromEntries(
    keys.map((k) => {
      const [a, b] = [current[k] as number | null, previous[k] as number | null]
      const abs = a !== null && b !== null ? Math.round((a - b) * 10_000) / 10_000 : null
      return [k, { abs, pct: abs !== null && b ? Math.round((abs / Math.abs(b)) * 10_000) / 100 : null }]
    }),
  )
}

interface MetaInput {
  kept: number
  total: number
  limit: number
  started: number
  query: AnalyticsQuery
  grain: TimeGrain
  field: string
  window: Window | null
}

function metaOf(m: MetaInput) {
  const elapsed = Math.round((performance.now() - m.started) * 100) / 100
  const temporal = (m.query.dimensions ?? []).some((d) => DIM_META.get(d)?.type === "temporal")
  return {
    row_count: m.kept,
    truncated: m.kept < m.total,
    limit: m.limit,
    elapsed_ms: elapsed,
    sql_ms: elapsed,
    cached: false,
    time_grain: temporal ? m.grain : null,
    date_range: m.window ? { field: m.field, from: m.window.from, to: m.window.to } : null,
  }
}

function compareWith(scoped: Book[], query: AnalyticsQuery, window: Window, field: string, totals: Row) {
  const measures = query.measures ?? ["books"]
  const prevWindow = previousWindow(window, query.compare as "previous_period" | "previous_year")
  const inPrev = scoped.filter((b) => inWindow(b, field, prevWindow))
  const prevTotals = measureValues(measures, inPrev)
  const rows = sortRows(buildRows(inPrev, query, prevWindow).rows, query, query.dimensions ?? [], measures).map((r) => r.row)
  return { range: { field, from: prevWindow.from, to: prevWindow.to }, rows, totals: prevTotals, delta: delta(totals, prevTotals, measures) }
}

export function runQuery(allBooks: Book[], query: AnalyticsQuery, now = new Date()) {
  const started = performance.now()
  validate(query)
  const measures = query.measures ?? ["books"]
  const dimensions = query.dimensions ?? []
  const field = query.date_field ?? "added_at"
  const scoped = filterBooks(allBooks, query.filter ?? { op: "and", children: [] })
  const window = resolveRange(query.date_range, now.toISOString().slice(0, 10))
  const inRange = scoped.filter((b) => inWindow(b, field, window))
  const current = buildRows(inRange, query, window)
  const sorted = sortRows(current.rows, query, dimensions, measures)
  const limit = query.limit ?? 1000
  const kept = sorted.slice(0, limit)
  const totals = measureValues(measures, inRange)
  const comparison = query.compare && window ? compareWith(scoped, query, window, field, totals) : null
  return {
    columns: columnsOf(query, current.grain),
    rows: kept.map((r) => r.row),
    drill: kept.map((r) => r.drill),
    totals,
    ...(comparison ? { comparison } : {}),
    meta: metaOf({ kept: kept.length, total: sorted.length, limit, started, query, grain: current.grain, field, window }),
  }
}

export { MONTHS, WEEKDAYS, DIMENSION_DEFS }
