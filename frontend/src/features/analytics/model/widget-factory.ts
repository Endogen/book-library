/** Builds widgets for dashboards: default sizes per chart type, titles from a query, and placement at the bottom. */
import { analyticsQuerySchema, type AnalyticsCatalog, type AnalyticsQuery, type Layout, type ResolvedQuery, type Widget, type WidgetType } from "@/lib/api/schemas/analytics"
import { addItem, bottomOf, type GridItem } from "./grid-layout"
import { CHART_TYPES, dimensionsOf, effectiveChart, fromQuery, toQuery, type ChartType, type ExplorerState } from "./explorer-state"

const SIZES: Partial<Record<WidgetType, [number, number]>> = {
  kpi: [3, 3],
  donut: [4, 6],
  pie: [4, 6],
  radar: [4, 6],
  leaderboard: [4, 6],
  table: [12, 6],
  pivot: [12, 8],
  heatmap: [6, 6],
  text: [6, 3],
  insight: [6, 6],
}

export function defaultSize(type: WidgetType): { w: number; h: number } {
  const [w, h] = SIZES[type] ?? [6, 6]
  return { w, h }
}

const label = (catalog: AnalyticsCatalog | null | undefined, key: string) => catalog?.measures.find((m) => m.key === key)?.label ?? catalog?.dimensions.find((d) => d.key === key)?.label ?? key.replace(/_/g, " ")

/** "Books by Category", "Books and Pages by Author", "Books". */
export function titleFor(state: Pick<ExplorerState, "measures" | "group" | "split">, catalog: AnalyticsCatalog | null | undefined): string {
  const measures = state.measures.map((m) => label(catalog, m)).join(" and ")
  const dims = dimensionsOf(state as ExplorerState).map((d) => label(catalog, d))
  return dims.length ? `${measures} by ${dims.join(" and ")}` : measures
}

let counter = 0
/** Widget ids are readable slugs, unique within a dashboard. */
export function widgetId(existing: readonly string[], base = "widget"): string {
  let id = ""
  do id = `${base}-${(Date.now() + counter++).toString(36)}`
  while (existing.includes(id))
  return id
}

export interface NewWidget {
  type: ChartType | "text" | "insight"
  title: string
  query?: AnalyticsQuery
  viz?: Record<string, unknown>
}

/** A widget placed below everything else on `widgets`' grid. */
export function placeWidget(widgets: Widget[], spec: NewWidget): Widget {
  const { w, h } = defaultSize(spec.type)
  const items: GridItem[] = widgets.map((x) => ({ id: x.id, ...x.layout }))
  const layout: Layout = { x: 0, y: bottomOf(items), w, h }
  return {
    id: widgetId(widgets.map((x) => x.id)),
    type: spec.type,
    title: spec.title,
    description: null,
    ...(spec.query ? { query: analyticsQuerySchema.parse(spec.query) } : {}),
    viz: spec.viz ?? {},
    layout,
  }
}

/** Layouts of `widgets` after adding one more item (used when gravity should settle the grid too). */
export const withWidget = (widgets: Widget[], widget: Widget): Widget[] => {
  const items = addItem(
    widgets.map((x) => ({ id: x.id, ...x.layout })),
    { id: widget.id, ...widget.layout },
  )
  const byId = new Map(items.map((i) => [i.id, i]))
  return [...widgets, widget].map((x) => {
    const i = byId.get(x.id)
    return i ? { ...x, layout: { x: i.x, y: i.y, w: i.w, h: i.h } } : x
  })
}

/* --------------------------------------------------- editing a stored widget */

/** Query fields the explorer builder owns; everything else a stored query carries (buckets, gap fill) is kept. */
const BUILDER_KEYS = ["date_range", "date_field", "time_grain", "sort", "limit", "compare"] as const

/** The builder state a widget starts from. */
export function stateOfWidget(widget: Pick<Widget, "type" | "query" | "viz">): ExplorerState {
  const base = fromQuery(widget.query ?? {})
  const chart = (CHART_TYPES as readonly string[]).includes(widget.type) ? (widget.type as ChartType) : "auto"
  return { ...base, chart, stacked: widget.viz.stacked === true }
}

/** The stored query after the builder changed `state`, keeping fields the builder does not edit. */
export function queryWithState(base: AnalyticsQuery | undefined, state: ExplorerState): ResolvedQuery {
  const kept: Record<string, unknown> = { ...base }
  for (const key of BUILDER_KEYS) delete kept[key]
  return analyticsQuerySchema.parse({ ...kept, ...toQuery(state) })
}

/** The widget fields a builder state implies; `rows` lets "auto" pick a chart from the data. */
export function widgetFromState(widget: Widget, state: ExplorerState, catalog: AnalyticsCatalog | null, rows: number | null): Widget {
  const type = state.chart === "auto" ? (catalog ? effectiveChart(state, catalog, rows) : (widget.type as ChartType)) : state.chart
  const { stacked: _old, ...viz } = widget.viz
  return { ...widget, type, query: queryWithState(widget.query, state), viz: state.stacked ? { ...viz, stacked: true } : viz }
}
