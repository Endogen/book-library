/**
 * Turns a query result into the shapes charts draw: category x series matrices (top-N + Other, second dimension
 * pivoted into series, previous period aligned), scatter points, heatmap grids. Pure functions; every cell keeps the
 * index of the result row it came from so a click can resolve its drill-down filter.
 */
import type { AnalyticsQueryResult, FilterGroup, ResultColumn, ResultRow } from "@/lib/api/schemas/analytics"
import { formatDimensionLabel, type Localization } from "./format"

export interface Cat {
  key: string
  raw: unknown
  label: string
  /** Result row that produced this category (-1 for the aggregated "Other"). */
  row: number
}
export interface Ser {
  key: string
  label: string
  measure: string
  format: string | null
}
export interface SeriesData {
  categories: Cat[]
  series: Ser[]
  /** values[series][category] */
  values: (number | null)[][]
  /** rows[series][category]: result row index for drill-down, -1 for aggregated cells, -2 when absent. */
  rows: number[][]
  /** Previous period, aligned to `values`. */
  compare?: (number | null)[][]
  dimension: ResultColumn | null
  temporal: boolean
}

export interface BuildOptions {
  topN?: number
  /** Whether a measure can be summed into "Other" (catalog `additive`). */
  additive?: (measure: string) => boolean
  /** Dimension keys whose values are enum vocabulary (rarity, condition ...). */
  enumKeys?: ReadonlySet<string>
  /** Short period labels for axes. */
  short?: boolean
  /** Max series before the tail collapses into "Other" (second dimension). */
  maxSeries?: number
  /** The owner's currency and locale for money, numbers and dates (`useFormatOptions`). */
  format?: Localization
}

export const OTHER = "Other"
const ABSENT = -2
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)

export const dimensionColumns = (r: AnalyticsQueryResult) => r.columns.filter((c) => c.kind === "dimension")
export const measureColumns = (r: AnalyticsQueryResult) => r.columns.filter((c) => c.kind === "measure")

function labeler(col: ResultColumn | undefined, opts: BuildOptions) {
  return (raw: unknown) => formatDimensionLabel(raw, { key: col?.key, grain: col?.grain, short: opts.short, locale: opts.format?.locale, enumLike: col ? opts.enumKeys?.has(col.key) : false })
}

const ser = (m: ResultColumn): Ser => ({ key: m.key, label: m.label || m.key, measure: m.key, format: m.format ?? null })

/* ------------------------------------------------------- single dimension */

function singleDimension(r: AnalyticsQueryResult, opts: BuildOptions): SeriesData {
  const dim = dimensionColumns(r)[0] ?? null
  const label = labeler(dim ?? undefined, opts)
  const measures = measureColumns(r)
  const categories: Cat[] = r.rows.map((row, i) => {
    const raw = dim ? row[dim.key] : measures[0]?.label
    return { key: String(raw), raw, label: label(raw), row: i }
  })
  return {
    categories,
    series: measures.map(ser),
    values: measures.map((m) => r.rows.map((row) => num(row[m.key]))),
    rows: measures.map(() => r.rows.map((_, i) => i)),
    dimension: dim,
    temporal: dim?.type === "temporal",
  }
}

/* ------------------------------------------------------ two or more dimensions */

function seriesLabel(row: ResultRow, dims: ResultColumn[], opts: BuildOptions): string {
  return dims.slice(1).map((d) => labeler(d, opts)(row[d.key])).join(" · ")
}

function pivotSecond(r: AnalyticsQueryResult, opts: BuildOptions): SeriesData {
  const dims = dimensionColumns(r)
  const measure = measureColumns(r)[0]
  const catCol = dims[0]
  const label = labeler(catCol, opts)
  const cats = new Map<string, Cat>()
  const sers = new Map<string, Ser>()
  const cells = new Map<string, { value: number | null; row: number }>()
  r.rows.forEach((row, i) => {
    const catKey = String(row[catCol.key])
    if (!cats.has(catKey)) cats.set(catKey, { key: catKey, raw: row[catCol.key], label: label(row[catCol.key]), row: i })
    const sLabel = seriesLabel(row, dims, opts)
    if (!sers.has(sLabel)) sers.set(sLabel, { key: sLabel, label: sLabel, measure: measure.key, format: measure.format ?? null })
    cells.set(`${sLabel}\u0000${catKey}`, { value: num(row[measure.key]), row: i })
  })
  const categories = [...cats.values()]
  const series = [...sers.values()]
  const at = (s: Ser, c: Cat) => cells.get(`${s.key}\u0000${c.key}`)
  return {
    categories,
    series,
    values: series.map((s) => categories.map((c) => at(s, c)?.value ?? null)),
    rows: series.map((s) => categories.map((c) => at(s, c)?.row ?? ABSENT)),
    dimension: catCol,
    temporal: catCol.type === "temporal",
  }
}

/* ------------------------------------------------------------ top N / other */

const total = (data: SeriesData, c: number) => data.values.reduce((n, s) => n + (s[c] ?? 0), 0)

function pick<T>(items: T[], idx: number[]): T[] {
  return idx.map((i) => items[i])
}

function foldOther(data: SeriesData, keep: number[], rest: number[], additive: boolean): SeriesData {
  const categories = pick(data.categories, keep)
  const values = data.values.map((s) => pick(s, keep))
  const rows = data.rows.map((s) => pick(s, keep))
  const compare = data.compare?.map((s) => pick(s, keep))
  if (additive && rest.length > 0) {
    categories.push({ key: OTHER, raw: OTHER, label: OTHER, row: -1 })
    data.values.forEach((s, si) => values[si].push(rest.reduce((n, c) => n + (s[c] ?? 0), 0)))
    data.compare?.forEach((s, si) => compare?.[si].push(rest.reduce((n, c) => n + (s[c] ?? 0), 0)))
    rows.forEach((s) => s.push(-1))
  }
  return { ...data, categories, values, rows, compare }
}

function applyTopN(data: SeriesData, opts: BuildOptions): SeriesData {
  const n = opts.topN
  if (!n || data.categories.length <= n) return data
  const order = data.categories.map((_, i) => i)
  order.sort((a, b) => total(data, b) - total(data, a))
  const keep = order.slice(0, n).sort((a, b) => a - b)
  const rest = order.slice(n)
  const additive = data.series.every((s) => opts.additive?.(s.measure) ?? false)
  return foldOther(data, keep, rest, additive)
}

/** Same top-N logic for the second dimension (series), so legends stay readable. */
function limitSeries(data: SeriesData, max: number, additive: boolean): SeriesData {
  if (data.series.length <= max) return data
  const order = data.series.map((_, i) => i).sort((a, b) => sum(data.values[b]) - sum(data.values[a]))
  const keep = order.slice(0, max - 1).sort((a, b) => a - b)
  const rest = order.slice(max - 1)
  const series = pick(data.series, keep)
  const values = pick(data.values, keep)
  const rows = pick(data.rows, keep)
  if (additive) {
    series.push({ key: OTHER, label: OTHER, measure: data.series[0].measure, format: data.series[0].format })
    values.push(data.categories.map((_, c) => rest.reduce((n, s) => n + (data.values[s][c] ?? 0), 0)))
    rows.push(data.categories.map(() => -1))
  }
  return { ...data, series, values, rows }
}

const sum = (xs: (number | null)[]) => xs.reduce<number>((n, v) => n + (v ?? 0), 0)

/* ---------------------------------------------------------------- comparison */

function attachComparison(data: SeriesData, r: AnalyticsQueryResult, labelOf: (raw: unknown) => string): SeriesData {
  const cmp = r.comparison
  const dim = data.dimension
  if (!cmp || !dim || dimensionColumns(r).length !== 1) return data
  if (data.temporal) return { ...data, compare: data.series.map((s) => data.categories.map((_, c) => num(cmp.rows[c]?.[s.measure]))) }
  const byLabel = new Map(cmp.rows.map((row) => [labelOf(row[dim.key]), row]))
  return { ...data, compare: data.series.map((s) => data.categories.map((c) => num(byLabel.get(c.label)?.[s.measure]))) }
}

/** Category x series matrix for bar, column, line, area, pie, donut, radar, treemap and leaderboard charts. */
export function buildSeriesData(r: AnalyticsQueryResult, opts: BuildOptions = {}): SeriesData {
  const dims = dimensionColumns(r)
  const base = dims.length >= 2 ? pivotSecond(r, opts) : singleDimension(r, opts)
  const limited = dims.length >= 2 ? limitSeries(base, opts.maxSeries ?? 8, opts.additive?.(base.series[0]?.measure ?? "") ?? false) : base
  const withCompare = attachComparison(limited, r, labeler(dims[0], opts))
  return applyTopN(withCompare, opts)
}

/* ---------------------------------------------------------------- drill filter */

/** Filter selecting exactly the books of one mark (cell `s`,`c`), or the books outside the shown top N. */
export function markFilter(data: SeriesData, r: AnalyticsQueryResult, s: number, c: number): FilterGroup | null {
  const row = data.rows[s]?.[c]
  if (row === undefined || row === ABSENT) return null
  if (row >= 0) return r.drill[row] ?? null
  const dim = data.dimension
  if (!dim) return null
  const shown = data.categories.filter((cat) => cat.row >= 0).map((cat) => cat.raw)
  return { op: "and", children: [{ field: dim.key, op: "nin", value: shown }] }
}

/* ------------------------------------------------------------------ scatter */

export interface ScatterPoint {
  row: number
  label: string
  x: number
  y: number
  size: number | null
}

export function buildScatter(r: AnalyticsQueryResult, opts: BuildOptions = {}): ScatterPoint[] {
  const dim = dimensionColumns(r)[0]
  const [mx, my, ms] = measureColumns(r)
  const label = labeler(dim, opts)
  if (!mx || !my) return []
  return r.rows.flatMap((row, i) => {
    const [x, y] = [num(row[mx.key]), num(row[my.key])]
    return x === null || y === null ? [] : [{ row: i, label: label(dim ? row[dim.key] : ""), x, y, size: ms ? num(row[ms.key]) : null }]
  })
}

/* ------------------------------------------------------------------ heatmap */

export interface HeatCell {
  x: number
  y: number
  value: number | null
  row: number
}
export interface HeatGrid {
  xs: { raw: unknown; label: string }[]
  ys: { raw: unknown; label: string }[]
  cells: HeatCell[]
  min: number
  max: number
}

export function buildHeatmap(r: AnalyticsQueryResult, opts: BuildOptions = {}): HeatGrid {
  const [dx, dy] = dimensionColumns(r)
  const measure = measureColumns(r)[0]
  const xs = new Map<string, { raw: unknown; label: string }>()
  const ys = new Map<string, { raw: unknown; label: string }>()
  const lx = labeler(dx, opts)
  const ly = labeler(dy, opts)
  const keep = <T extends { raw: unknown }>(map: Map<string, T>, raw: unknown, make: () => T) => {
    const key = String(raw)
    if (!map.has(key)) map.set(key, make())
    return [...map.keys()].indexOf(key)
  }
  const cells = r.rows.map((row, i) => ({
    x: keep(xs, row[dx.key], () => ({ raw: row[dx.key], label: lx(row[dx.key]) })),
    y: keep(ys, row[dy.key], () => ({ raw: row[dy.key], label: ly(row[dy.key]) })),
    value: num(row[measure.key]),
    row: i,
  }))
  const values = cells.flatMap((c) => (c.value === null ? [] : [c.value]))
  return { xs: [...xs.values()], ys: [...ys.values()], cells, min: values.length ? Math.min(...values) : 0, max: values.length ? Math.max(...values) : 0 }
}

/* ------------------------------------------------------------------ periods */

const pad = (n: number) => String(n).padStart(2, "0")
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
const parse = (s: string) => new Date(`${s}T00:00:00Z`)

function stepPeriod(start: string, grain: string): string {
  const d = parse(start)
  if (grain === "day") d.setUTCDate(d.getUTCDate() + 1)
  else if (grain === "week") d.setUTCDate(d.getUTCDate() + 7)
  else d.setUTCMonth(d.getUTCMonth() + (grain === "year" ? 12 : grain === "quarter" ? 3 : 1))
  return iso(d)
}

/** Period starts from the first to the last label, no holes (used when the engine did not gap-fill). */
export function fillPeriods(labels: string[], grain: string): string[] {
  if (labels.length === 0) return []
  const sorted = [...labels].sort()
  const out: string[] = []
  for (let p = sorted[0]; p <= sorted[sorted.length - 1] && out.length < 2000; p = stepPeriod(p, grain)) out.push(p)
  return out
}
