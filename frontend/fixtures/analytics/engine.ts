/**
 * A small, honest implementation of the analytics query engine over fixture books, speaking the real wire
 * contract (`columns` objects, parallel `drill`, `comparison.range`, `meta`, agent-friendly 422s). It exists so
 * the UI runs without Postgres; the semantics follow `backend/.../services/analytics` (ARCHITECTURE section 10).
 */
import type { Book } from "../../src/lib/api/schemas"
import { type AnalyticsQuery, type TimeGrain } from "../../src/lib/api/schemas/analytics.ts"
import catalogSnapshot from "./snapshots/catalog.json" with { type: "json" }
import { filterBooks, scopeOf } from "./filters.ts"
import { niceStep, type BucketScheme } from "./buckets.ts"
import { shapeRows, type DimCtx } from "./grouping.ts"
import { DIM, DIMENSION_DEFS, MEASURE_FNS, MONTHS, WEEKDAYS, type DimensionDef } from "./semantic.ts"
import { previousWindow, resolveRange, type Window } from "./temporal.ts"
import { QueryError, validate, type QueryProblem } from "./validation.ts"

export { filterBooks, resolveRange }
export type { Window }
type Row = Record<string, unknown>

export { QueryError, type QueryProblem }
export const catalog = () => catalogSnapshot
const MEASURE_META = new Map(catalogSnapshot.measures.map((m) => [m.key, m]))
const DIM_META = new Map(catalogSnapshot.dimensions.map((d) => [d.key, d]))

/* -------------------------------------------------------------------- buckets */

/** Bucket scheme of every numeric dimension in the query: the caller's override, the fixed step, else sized from the data. */
function bucketSchemes(books: Book[], query: AnalyticsQuery): Map<string, BucketScheme> {
  const schemes = new Map<string, BucketScheme>()
  for (const key of query.dimensions ?? []) {
    const def = DIM.get(key) as DimensionDef
    if (!def.bucket) continue
    const style = def.bucket.style
    const override = query.bucket_overrides?.[key]
    if (override) schemes.set(key, "edges" in override ? { edges: override.edges, style: "range" } : { step: override.size, style })
    else if (def.bucket.step) schemes.set(key, { step: def.bucket.step, style })
    else schemes.set(key, { step: autoStep(books, def), style })
  }
  return schemes
}

function autoStep(books: Book[], def: DimensionDef): number {
  const values = books.flatMap((b) => def.raw(b)).filter((v): v is number => typeof v === "number")
  const minimum = def.bucket?.minimumStep ?? 1
  return values.length ? niceStep(Math.min(...values), Math.max(...values), minimum) : minimum
}

function contexts(query: AnalyticsQuery, grain: TimeGrain, window: Window | null, schemes: Map<string, BucketScheme>): DimCtx[] {
  const field = query.date_field ?? "added_at"
  return (query.dimensions ?? []).map((key) => ({ def: DIM.get(key) as DimensionDef, grain, scheme: schemes.get(key), window: key === field ? window : null }))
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

const measureValues = (keys: string[], books: Book[]): Row => Object.fromEntries(keys.map((k) => [k, MEASURE_FNS[k](books)]))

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
  rows: number
  truncated: boolean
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
    row_count: m.rows,
    truncated: m.truncated,
    limit: m.limit,
    elapsed_ms: elapsed,
    sql_ms: elapsed,
    cached: false,
    time_grain: temporal ? m.grain : null,
    date_range: m.window ? { field: m.field, from: m.window.from, to: m.window.to } : null,
  }
}

interface Scope {
  scoped: Book[]
  field: string
  grain: TimeGrain
  schemes: Map<string, BucketScheme>
}

function compareWith(scope: Scope, query: AnalyticsQuery, window: Window, totals: Row) {
  const measures = query.measures ?? ["books"]
  const prevWindow = previousWindow(window, query.compare as "previous_period" | "previous_year")
  const inPrev = scope.scoped.filter((b) => inWindow(b, scope.field, prevWindow))
  const prevTotals = measureValues(measures, inPrev)
  const { rows } = shapeRows(inPrev, query, contexts(query, scope.grain, prevWindow, scope.schemes))
  return { range: { field: scope.field, from: prevWindow.from, to: prevWindow.to }, rows, totals: prevTotals, delta: delta(totals, prevTotals, measures) }
}

export function runQuery(allBooks: Book[], query: AnalyticsQuery, now = new Date()) {
  const started = performance.now()
  validate(query)
  const measures = query.measures ?? ["books"]
  const field = query.date_field ?? "added_at"
  const grain = query.time_grain ?? "month"
  const scoped = filterBooks(allBooks, scopeOf(query.filter, query.book_filters))
  const window = resolveRange(query.date_range, now.toISOString().slice(0, 10))
  const inRange = scoped.filter((b) => inWindow(b, field, window))
  const schemes = bucketSchemes(inRange, query)
  const shaped = shapeRows(inRange, query, contexts(query, grain, window, schemes))
  const totals = measureValues(measures, inRange)
  const comparison = query.compare && window ? compareWith({ scoped, field, grain, schemes }, query, window, totals) : null
  return {
    columns: columnsOf(query, grain),
    rows: shaped.rows,
    drill: shaped.drill,
    totals,
    ...(comparison ? { comparison } : {}),
    meta: metaOf({ rows: shaped.rows.length, truncated: shaped.truncated, limit: query.limit ?? 1000, started, query, grain, field, window }),
  }
}

export { MONTHS, WEEKDAYS, DIMENSION_DEFS }
