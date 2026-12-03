/** Pure logic behind the table, pivot and leaderboard widgets: cell text, sorting, paging, totals, heat intensity. */
import type { AnalyticsQueryResult, ResultColumn, ResultRow } from "@/lib/api/schemas/analytics"
import { buildHeatmap, dimensionColumns, measureColumns, type BuildOptions, type HeatGrid } from "./chart-data"
import { formatDimensionLabel, formatValue } from "./format"

export type SortDir = "asc" | "desc"
export interface SortState {
  key: string
  dir: SortDir
}

export function cellText(col: ResultColumn, value: unknown, opts: BuildOptions = {}, compact = false): string {
  if (col.kind === "measure") return formatValue(value, col.format, { ...opts.format, compact })
  return formatDimensionLabel(value, { key: col.key, grain: col.grain, short: opts.short, locale: opts.format?.locale, enumLike: opts.enumKeys?.has(col.key) ?? false })
}

const compareValues = (a: unknown, b: unknown): number => {
  const na = typeof a === "number"
  const nb = typeof b === "number"
  if (na && nb) return a - b
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1
  if (b === null || b === undefined) return -1
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" })
}

/** Result row indexes ordered by a column; nulls sort last in both directions. Without a sort the engine order stays. */
export function sortedIndexes(rows: ResultRow[], sort: SortState | null): number[] {
  const idx = rows.map((_, i) => i)
  if (!sort) return idx
  const sign = sort.dir === "asc" ? 1 : -1
  return idx.sort((a, b) => {
    const [va, vb] = [rows[a][sort.key], rows[b][sort.key]]
    const nullish = (v: unknown) => v === null || v === undefined
    if (nullish(va) || nullish(vb)) return compareValues(va, vb)
    return sign * compareValues(va, vb) || a - b
  })
}

/** Cycles none -> desc (measures) / asc (dimensions) -> the other direction -> none. */
export function nextSort(current: SortState | null, col: ResultColumn): SortState | null {
  const first: SortDir = col.kind === "measure" ? "desc" : "asc"
  if (!current || current.key !== col.key) return { key: col.key, dir: first }
  if (current.dir === first) return { key: col.key, dir: first === "asc" ? "desc" : "asc" }
  return null
}

export interface Page {
  from: number
  to: number
  pages: number
  page: number
}

export function pageOf(total: number, page: number, size: number): Page {
  const pages = Math.max(1, Math.ceil(total / Math.max(1, size)))
  const p = Math.min(Math.max(0, page), pages - 1)
  return { page: p, pages, from: total === 0 ? 0 : p * size, to: Math.min(total, (p + 1) * size) }
}

/** 0..1 intensity of a value within a column, for conditional formatting (negative values map to 0). */
export function intensity(value: unknown, max: number): number {
  return typeof value === "number" && max > 0 ? Math.min(1, Math.max(0, value / max)) : 0
}

export const columnMax = (rows: ResultRow[], key: string): number => rows.reduce((m, r) => (typeof r[key] === "number" ? Math.max(m, r[key] as number) : m), 0)

/* ------------------------------------------------------------------ pivot */

export interface Pivot {
  grid: HeatGrid
  /** cell[y][x] -> value and result row (-2 when the combination is absent). */
  cell: { value: number | null; row: number }[][]
  rowTotals: (number | null)[] | null
  colTotals: (number | null)[] | null
  grand: number | null
  measure: ResultColumn
}

const sum = (xs: (number | null)[]) => xs.reduce<number>((n, v) => n + (v ?? 0), 0)

function pivotTotals(cell: Pivot["cell"], cols: number, grid: HeatGrid): Pick<Pivot, "rowTotals" | "colTotals" | "grand"> {
  return {
    rowTotals: cell.map((row) => sum(row.map((c) => c.value))),
    colTotals: Array.from({ length: cols }, (_, x) => sum(cell.map((row) => row[x].value))),
    grand: sum(grid.cells.map((c) => c.value)),
  }
}

/** Rows = first dimension, columns = second dimension, values = first measure. Totals only when the measure adds up. */
export function buildPivot(r: AnalyticsQueryResult, opts: BuildOptions & { totals?: boolean } = {}): Pivot | null {
  const dims = dimensionColumns(r)
  const measure = measureColumns(r)[0]
  if (dims.length < 2 || !measure) return null
  // The heat grid is (x = first dimension, y = second); a pivot reads best the other way round.
  const base = buildHeatmap(r, opts)
  const grid: HeatGrid = { ...base, xs: base.ys, ys: base.xs, cells: base.cells.map((c) => ({ ...c, x: c.y, y: c.x })) }
  const cell = grid.ys.map(() => grid.xs.map(() => ({ value: null as number | null, row: -2 })))
  for (const c of grid.cells) cell[c.y][c.x] = { value: c.value, row: c.row }
  const totals = opts.totals === true && (opts.additive?.(measure.key) ?? true)
  return { grid, cell, measure, ...(totals ? pivotTotals(cell, grid.xs.length, grid) : { rowTotals: null, colTotals: null, grand: null }) }
}

/* ------------------------------------------------------------ leaderboard */

export interface Rank {
  rank: number
  row: number
  label: string
  value: number | null
  /** Bar length 0..1 against the largest value shown. */
  share: number
}

/** Ranks rows by the first measure (descending) with ties sharing a rank, like a sports table. */
export function buildLeaderboard(r: AnalyticsQueryResult, opts: BuildOptions & { limit?: number } = {}): Rank[] {
  const dim = dimensionColumns(r)[0]
  const measure = measureColumns(r)[0]
  if (!measure) return []
  const order = sortedIndexes(r.rows, { key: measure.key, dir: "desc" }).slice(0, opts.limit ?? 10)
  const max = Math.max(0, ...order.map((i) => (typeof r.rows[i][measure.key] === "number" ? (r.rows[i][measure.key] as number) : 0)))
  let last: number | null | undefined
  let rank = 0
  return order.map((i, k) => {
    const value = typeof r.rows[i][measure.key] === "number" ? (r.rows[i][measure.key] as number) : null
    if (value !== last) rank = k + 1
    last = value
    return { rank, row: i, label: dim ? cellText(dim, r.rows[i][dim.key], opts) : measure.label, value, share: max > 0 && value !== null ? Math.max(0, value) / max : 0 }
  })
}
