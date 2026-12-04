/** What a click on a chart mark means: the filter selecting exactly that mark's books, and a chip label for it. */
import { isGroup, type AnalyticsQueryResult, type FilterGroup, type ResultColumn } from "@/lib/api/schemas/analytics"
import { dimensionColumns, OTHER, type BuildOptions, type CompositeMark, type SeriesData } from "./chart-data"
import { cellText } from "./table-model"

export interface MarkTarget {
  filter: FilterGroup
  label: string
}

function otherTarget(data: SeriesData | null): MarkTarget | null {
  const dim = data?.dimension
  if (!data || !dim) return null
  const shown = data.categories.filter((c) => c.row >= 0).map((c) => c.raw)
  return { filter: { op: "and", children: [{ field: dim.key, op: "nin", value: shown }] }, label: `${dim.label}: ${OTHER}` }
}

function rowLabel(result: AnalyticsQueryResult, row: number, dims: ResultColumn[], build: BuildOptions): string {
  const values = result.rows[row] ?? {}
  return dims.map((d) => `${d.label}: ${cellText(d, values[d.key], build)}`).join(" · ")
}

/** A whole category of pivoted data: the drill rules of its first row that constrain the category dimension. */
function categoryTarget(result: AnalyticsQueryResult, drill: FilterGroup, row: number, fields: string[], build: BuildOptions): MarkTarget {
  const keep = new Set(fields)
  const children = drill.children.filter((n) => !isGroup(n) && keep.has(n.field))
  return { filter: { op: "and", children }, label: rowLabel(result, row, dimensionColumns(result).filter((d) => keep.has(d.key)), build) }
}

/** The folded "Other" series at one category: exactly the books of the rows it sums. */
function foldedTarget(result: AnalyticsQueryResult, drills: FilterGroup[], row: number, build: BuildOptions): MarkTarget {
  const [category, ...series] = dimensionColumns(result)
  const filter: FilterGroup = drills.length === 1 ? drills[0] : { op: "or", children: drills }
  const otherLabel = `${series.map((d) => d.label).join(" · ")}: ${OTHER}`
  return { filter, label: category ? `${rowLabel(result, row, [category], build)} · ${otherLabel}` : otherLabel }
}

function compositeTarget(result: AnalyticsQueryResult, mark: CompositeMark | undefined, build: BuildOptions): MarkTarget | null {
  const drills = (mark?.rows ?? []).flatMap((r) => (result.drill[r] ? [result.drill[r]] : []))
  if (!mark || drills.length === 0) return null
  return mark.fields ? categoryTarget(result, drills[0], mark.rows[0], mark.fields, build) : foldedTarget(result, drills, mark.rows[0], build)
}

/** The filter of every addressable mark, indexed like `MarkEvent.row`: result rows first, then `data.composite`. */
export function markFilters(result: AnalyticsQueryResult, data: SeriesData | null): (FilterGroup | null)[] {
  const composite = (data?.composite ?? []).map((mark) => compositeTarget(result, mark, {})?.filter ?? null)
  return [...result.rows.map((_, i) => result.drill[i] ?? null), ...composite]
}

/**
 * `row` is a result row index, -1 for the aggregated "Other" category of a top-N chart, or `result.rows.length + k`
 * for `data.composite[k]` (a pivoted category across all series, or the folded "Other" series at one category).
 */
export function markTarget(result: AnalyticsQueryResult, data: SeriesData | null, row: number, build: BuildOptions = {}): MarkTarget | null {
  if (row === -1) return otherTarget(data)
  if (row >= result.rows.length) return compositeTarget(result, data?.composite?.[row - result.rows.length], build)
  const filter = result.drill[row]
  const values = result.rows[row]
  if (!filter || !values) return null
  const label = rowLabel(result, row, dimensionColumns(result), build)
  return { filter, label: label || "All books" }
}
