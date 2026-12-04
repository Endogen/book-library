/**
 * Turns a query result into the shapes charts draw: category x series matrices (top-N + Other, second dimension
 * pivoted into series, previous period aligned), scatter points, heatmap grids. Pure functions; every cell keeps the
 * index of the result row it came from so a click can resolve its drill-down filter.
 */
import type { AnalyticsQueryResult, ResultColumn, ResultRow } from "@/lib/api/schemas/analytics"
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
/**
 * A mark without a result row of its own: a whole category of pivoted data, or the folded "Other" series at one
 * category. It is addressed as `rowCount + index` (past the last result row), so marks keep a single numeric key.
 */
export interface CompositeMark {
  /** Result rows the mark stands for; their drill filters, OR-ed, select its books. */
  rows: number[]
  /** Keep only the drill rules on these fields (a category across every series). Omitted keeps whole drill filters. */
  fields?: string[]
}
export interface SeriesData {
  categories: Cat[]
  series: Ser[]
  /** values[series][category] */
  values: (number | null)[][]
  /**
   * rows[series][category]: result row index for drill-down, -1 for the aggregated "Other" category, -2 when absent,
   * `>= result.rows.length` for a `composite` mark (the folded "Other" series).
   */
  rows: number[][]
  /** Marks addressed past the last result row (see `CompositeMark`). */
  composite?: CompositeMark[]
  /** Mark for a whole category (all series), when that is not `categories[c].row` (pivoted data). */
  categoryMarks?: number[]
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
    composite: categories.map((c) => ({ rows: [c.row], fields: [catCol.key] })),
    categoryMarks: categories.map((_, c) => r.rows.length + c),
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
  const categoryMarks = data.categoryMarks && pick(data.categoryMarks, keep)
  if (additive && rest.length > 0) {
    categories.push({ key: OTHER, raw: OTHER, label: OTHER, row: -1 })
    data.values.forEach((s, si) => values[si].push(rest.reduce((n, c) => n + (s[c] ?? 0), 0)))
    data.compare?.forEach((s, si) => compare?.[si].push(rest.reduce((n, c) => n + (s[c] ?? 0), 0)))
    rows.forEach((s) => s.push(-1))
    categoryMarks?.push(-1)
  }
  return { ...data, categories, values, rows, compare, categoryMarks }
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

/** The folded series' mark at each category: the rows it sums, as one composite mark (absent when it sums nothing). */
function foldedSeriesRows(data: SeriesData, rest: number[], rowCount: number): { rows: number[]; composite: CompositeMark[] } {
  const composite = [...(data.composite ?? [])]
  const rows = data.categories.map((_, c) => {
    const folded = rest.map((s) => data.rows[s][c]).filter((row) => row >= 0)
    if (folded.length === 0) return ABSENT
    composite.push({ rows: folded })
    return rowCount + composite.length - 1
  })
  return { rows, composite }
}

/** Same top-N logic for the second dimension (series), so legends stay readable. */
function limitSeries(data: SeriesData, max: number, additive: boolean, rowCount: number): SeriesData {
  if (data.series.length <= max) return data
  const order = data.series.map((_, i) => i).sort((a, b) => sum(data.values[b]) - sum(data.values[a]))
  const keep = order.slice(0, max - 1).sort((a, b) => a - b)
  const rest = order.slice(max - 1)
  const series = pick(data.series, keep)
  const values = pick(data.values, keep)
  const rows = pick(data.rows, keep)
  if (!additive) return { ...data, series, values, rows }
  const folded = foldedSeriesRows(data, rest, rowCount)
  series.push({ key: OTHER, label: OTHER, measure: data.series[0].measure, format: data.series[0].format })
  values.push(data.categories.map((_, c) => rest.reduce((n, s) => n + (data.values[s][c] ?? 0), 0)))
  rows.push(folded.rows)
  return { ...data, series, values, rows, composite: folded.composite }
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
  const limited = dims.length >= 2 ? limitSeries(base, opts.maxSeries ?? 8, opts.additive?.(base.series[0]?.measure ?? "") ?? false, r.rows.length) : base
  const withCompare = attachComparison(limited, r, labeler(dims[0], opts))
  return applyTopN(withCompare, opts)
}

/** The mark standing for category `c` across every series (line and radar hover columns). */
export const categoryMark = (data: SeriesData, c: number): number => data.categoryMarks?.[c] ?? data.categories[c]?.row ?? ABSENT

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

/** The distinct values of one heatmap axis in first-seen order; `at` adds a value on first sight and is O(1). */
function axis(label: (raw: unknown) => string) {
  const index = new Map<string, number>()
  const items: { raw: unknown; label: string }[] = []
  const at = (raw: unknown): number => {
    const key = String(raw)
    const known = index.get(key)
    if (known !== undefined) return known
    index.set(key, items.length)
    items.push({ raw, label: label(raw) })
    return items.length - 1
  }
  return { items, at }
}

export function buildHeatmap(r: AnalyticsQueryResult, opts: BuildOptions = {}): HeatGrid {
  const [dx, dy] = dimensionColumns(r)
  const measure = measureColumns(r)[0]
  const xs = axis(labeler(dx, opts))
  const ys = axis(labeler(dy, opts))
  const cells = r.rows.map((row, i) => ({ x: xs.at(row[dx.key]), y: ys.at(row[dy.key]), value: num(row[measure.key]), row: i }))
  const values = cells.flatMap((c) => (c.value === null ? [] : [c.value]))
  return { xs: xs.items, ys: ys.items, cells, min: values.length ? Math.min(...values) : 0, max: values.length ? Math.max(...values) : 0 }
}
