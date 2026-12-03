/** Quick lookups over the semantic catalog (measure polarity/additivity, enum vocabulary, labels). */
import type { AnalyticsCatalog, Dimension, FieldInfo, Measure } from "@/lib/api/schemas/analytics"
import type { BuildOptions } from "./chart-data"
import type { Localization } from "./format"

export interface CatalogIndex {
  catalog: AnalyticsCatalog | null
  measure: (key: string) => Measure | undefined
  dimension: (key: string) => Dimension | undefined
  field: (key: string) => FieldInfo | undefined
  /** Human label of any measure, dimension or filter field. */
  label: (key: string) => string
  additive: (key: string) => boolean
  enumKeys: ReadonlySet<string>
}

export function indexCatalog(catalog: AnalyticsCatalog | null | undefined): CatalogIndex {
  const measures = new Map((catalog?.measures ?? []).map((m) => [m.key, m]))
  const dimensions = new Map((catalog?.dimensions ?? []).map((d) => [d.key, d]))
  const fields = new Map((catalog?.fields ?? []).map((f) => [f.key, f]))
  const enumKeys = new Set([...dimensions.values(), ...fields.values()].filter((d) => d.value_kind === "enum").map((d) => d.key))
  return {
    catalog: catalog ?? null,
    measure: (key) => measures.get(key),
    dimension: (key) => dimensions.get(key),
    field: (key) => fields.get(key),
    label: (key) => measures.get(key)?.label ?? dimensions.get(key)?.label ?? fields.get(key)?.label ?? key.replace(/_/g, " "),
    additive: (key) => measures.get(key)?.additive ?? false,
    enumKeys,
  }
}

/** Chart build options for a widget's `viz` (top-N folding comes from `viz.top_n`). */
export function buildOptionsFor(index: CatalogIndex, viz: Record<string, unknown> = {}, format?: Localization): BuildOptions {
  const topN = typeof viz.top_n === "number" && viz.top_n > 0 ? viz.top_n : undefined
  return { topN, additive: index.additive, enumKeys: index.enumKeys, format }
}
