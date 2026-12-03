"use client"

import { useMemo, type ReactNode } from "react"
import type { AnalyticsQueryResult, CompareMode } from "@/lib/api/schemas/analytics"
import type { LegendItem } from "@/components/codex"
import { BarChart } from "../charts/bar-chart"
import { DataTable, PivotTable } from "../charts/data-table"
import { DonutChart } from "../charts/donut-chart"
import { CalendarHeatmap, HeatmapChart } from "../charts/heatmap-chart"
import type { ChartInteraction } from "../charts/kit"
import { LineAreaChart } from "../charts/line-area-chart"
import { Leaderboard } from "../charts/leaderboard"
import { RadarChart } from "../charts/radar-chart"
import { ScatterChart } from "../charts/scatter-chart"
import { TreemapChart } from "../charts/treemap-chart"
import { colorOf, type ChartProps } from "../charts/types"
import { buildHeatmap, buildScatter, buildSeriesData, dimensionColumns, measureColumns, type BuildOptions, type SeriesData } from "../model/chart-data"
import { formatValue } from "../model/format"
import type { ChartType } from "../model/explorer-state"
import { buildLeaderboard } from "../model/table-model"

/** Swatches for a multi-series chart (undefined when a legend would add nothing). */
export function legendItems(data: SeriesData, viz: Record<string, unknown>): LegendItem[] | undefined {
  if (viz.show_legend === false || data.series.length < 2) return undefined
  return data.series.map((s, i) => ({ label: s.label, color: colorOf(data, i, colorsOf(viz)) }))
}

export const COMPARE_LABEL: Record<CompareMode, string> = { previous_period: "previous period", previous_year: "previous year" }

export interface BodyProps {
  type: ChartType
  result: AnalyticsQueryResult
  viz: Record<string, unknown>
  build: BuildOptions
  interaction?: ChartInteraction
  compare?: CompareMode | null
  label: string
  /** Leading visual per leaderboard row (covers). */
  lead?: (row: number, label: string) => ReactNode
}

const bool = (v: unknown): boolean | undefined => (typeof v === "boolean" ? v : undefined)
const colorsOf = (viz: Record<string, unknown>) => (Array.isArray(viz.colors) ? viz.colors.filter((c): c is string => typeof c === "string") : undefined)

/** The series data a chart draws, shared with the host so it can resolve marks to filters. */
export function useSeriesData(result: AnalyticsQueryResult, build: BuildOptions): SeriesData {
  return useMemo(() => buildSeriesData(result, build), [result, build])
}

/** One measure's formatter, in the owner's currency and locale (`build.format`). */
const measureFmt = (p: BodyProps, format: string | null | undefined) => (v: number | null, compact?: boolean) => formatValue(v, format, { ...p.build.format, compact })

function chartProps(p: BodyProps, data: SeriesData): ChartProps {
  const fmt = (s: number, v: number | null, compact?: boolean) => measureFmt(p, data.series[s]?.format)(v, compact)
  return { data, fmt, locale: p.build.format?.locale, interaction: p.interaction, colors: colorsOf(p.viz), showValues: bool(p.viz.show_values), compareLabel: p.compare ? COMPARE_LABEL[p.compare] : undefined, label: p.label, enumKeys: p.build.enumKeys }
}

type Renderer = (p: BodyProps, data: SeriesData) => ReactNode

const orientation = (p: BodyProps, fallback: "horizontal" | "vertical") => (p.viz.orientation === "vertical" || p.viz.orientation === "horizontal" ? p.viz.orientation : fallback)

function donut(p: BodyProps, data: SeriesData, hollow: boolean) {
  const m = measureColumns(p.result)[0]
  const total = m ? p.result.totals[m.key] : undefined
  const center = hollow && m ? { value: formatValue(total, m.format, { ...p.build.format, compact: true }), caption: m.label } : undefined
  return <DonutChart {...chartProps(p, data)} donut={hollow} center={center} />
}

function scatter(p: BodyProps) {
  const points = buildScatter(p.result, p.build)
  const [mx, my, ms] = measureColumns(p.result)
  if (!mx || !my) return <p className="p-3 text-sm text-muted-foreground">A scatter plot needs two measures (x and y); a third sets the bubble size.</p>
  const spec = (m: typeof mx) => ({ label: m.label, fmt: measureFmt(p, m.format) })
  return <ScatterChart points={points} x={spec(mx)} y={spec(my)} size={ms ? spec(ms) : undefined} interaction={p.interaction} label={p.label} />
}

function heatmap(p: BodyProps, data: SeriesData) {
  const m = measureColumns(p.result)[0]
  if (p.viz.display === "calendar") return <CalendarHeatmap data={data} fmt={measureFmt(p, m?.format)} measureLabel={m?.label ?? ""} interaction={p.interaction} label={p.label} locale={p.build.format?.locale} />
  if (dimensionColumns(p.result).length < 2 || !m) return <p className="p-3 text-sm text-muted-foreground">A heatmap needs two group-by fields.</p>
  return <HeatmapChart grid={buildHeatmap(p.result, p.build)} fmt={measureFmt(p, m.format)} measureLabel={m.label} interaction={p.interaction} label={p.label} />
}

function leaderboard(p: BodyProps) {
  const m = measureColumns(p.result)[0]
  const limit = typeof p.viz.limit === "number" ? p.viz.limit : 10
  const ranks = buildLeaderboard(p.result, { ...p.build, limit })
  return <Leaderboard ranks={ranks} fmt={measureFmt(p, m?.format)} measureLabel={m?.label ?? ""} interaction={p.interaction} lead={p.lead ? (r) => p.lead?.(r.row, r.label) : undefined} label={p.label} />
}

const RENDERERS: Record<ChartType, Renderer> = {
  bar: (p, d) => <BarChart {...chartProps(p, d)} orientation={orientation(p, "horizontal")} stacked={bool(p.viz.stacked)} />,
  column: (p, d) => <BarChart {...chartProps(p, d)} orientation={orientation(p, "vertical")} stacked={bool(p.viz.stacked)} />,
  histogram: (p, d) => <BarChart {...chartProps(p, d)} orientation="vertical" histogram />,
  line: (p, d) => <LineAreaChart {...chartProps(p, d)} />,
  area: (p, d) => (p.viz.display === "calendar" ? heatmap(p, d) : <LineAreaChart {...chartProps(p, d)} area stacked={bool(p.viz.stacked) ?? true} />),
  pie: (p, d) => donut(p, d, false),
  donut: (p, d) => donut(p, d, true),
  treemap: (p, d) => <TreemapChart {...chartProps(p, d)} />,
  radar: (p, d) => <RadarChart {...chartProps(p, d)} />,
  heatmap,
  scatter: (p) => scatter(p),
  leaderboard: (p) => leaderboard(p),
  table: (p) => <DataTable result={p.result} build={p.build} pageSize={typeof p.viz.page_size === "number" ? p.viz.page_size : 10} interaction={p.interaction} label={p.label} />,
  pivot: (p) => <PivotTable result={p.result} build={p.build} totals={bool(p.viz.totals) ?? true} interaction={p.interaction} label={p.label} />,
  kpi: (p, d) => <BarChart {...chartProps(p, d)} orientation="horizontal" />,
}

/** Draws a query result as the given chart type. KPI tiles are drawn by the widget, not here. */
export function ChartBody(props: BodyProps & { data: SeriesData }) {
  return <>{RENDERERS[props.type](props, props.data)}</>
}
