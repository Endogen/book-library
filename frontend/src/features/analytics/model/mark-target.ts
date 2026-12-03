/** What a click on a chart mark means: the filter selecting exactly that mark's books, and a chip label for it. */
import type { AnalyticsQueryResult, FilterGroup } from "@/lib/api/schemas/analytics"
import { dimensionColumns, OTHER, type BuildOptions, type SeriesData } from "./chart-data"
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

/** `row` is a result row index, or -1 for the aggregated "Other" mark of a top-N chart. */
export function markTarget(result: AnalyticsQueryResult, data: SeriesData | null, row: number, build: BuildOptions = {}): MarkTarget | null {
  if (row === -1) return otherTarget(data)
  const filter = result.drill[row]
  const values = result.rows[row]
  if (!filter || !values) return null
  const label = dimensionColumns(result)
    .map((d) => `${d.label}: ${cellText(d, values[d.key], build)}`)
    .join(" · ")
  return { filter, label: label || "All books" }
}
