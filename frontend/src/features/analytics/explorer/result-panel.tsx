"use client"

import {
  AreaChart as AreaIcon,
  BarChartHorizontal,
  BarChart3,
  CircleDot,
  Download,
  Grid3x3,
  Hash,
  ImageDown,
  LineChart as LineIcon,
  PieChart,
  Radar,
  ScatterChart as ScatterIcon,
  Table2,
  TableProperties,
  Trophy,
  LayoutGrid,
  ChartColumn,
  type LucideIcon,
} from "lucide-react"
import { useMemo, useRef, useState, type RefObject } from "react"
import { ChartLegend } from "@/components/codex"
import { CodeSnippet } from "@/components/codex/CodeSnippet"
import { Button } from "@/components/ui/button"
import { useAnalyticsQuery } from "@/lib/api/analytics"
import type { AnalyticsCatalog, AnalyticsQueryResult } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import { DataTable } from "../charts/data-table"
import { downloadPng, downloadSvg, findChartSvg } from "../charts/export"
import type { ChartInteraction } from "../charts/kit"
import { buildOptionsFor, indexCatalog, type CatalogIndex } from "../model/catalog-index"
import type { SeriesData } from "../model/chart-data"
import { downloadBlob, toCsv } from "../model/csv"
import { CHART_TYPES, effectiveChart, toQuery, validTypes, type ChartType, type ExplorerState } from "../model/explorer-state"
import { describeQueryError } from "../model/query-error"
import { useFormatOptions } from "../shell/use-format-options"
import { ChartBody, legendItems, useSeriesData } from "../widgets/chart-body"
import { ChartSkeleton } from "../widgets/frame"
import { KpiTile } from "../widgets/kpi-tile"

export const CHART_META: Record<ChartType, { label: string; icon: LucideIcon }> = {
  kpi: { label: "Number", icon: Hash },
  bar: { label: "Bars", icon: BarChartHorizontal },
  column: { label: "Columns", icon: ChartColumn },
  line: { label: "Line", icon: LineIcon },
  area: { label: "Area", icon: AreaIcon },
  pie: { label: "Pie", icon: PieChart },
  donut: { label: "Donut", icon: CircleDot },
  treemap: { label: "Treemap", icon: LayoutGrid },
  scatter: { label: "Scatter", icon: ScatterIcon },
  heatmap: { label: "Heatmap", icon: Grid3x3 },
  histogram: { label: "Histogram", icon: BarChart3 },
  radar: { label: "Radar", icon: Radar },
  table: { label: "Table", icon: Table2 },
  pivot: { label: "Pivot", icon: TableProperties },
  leaderboard: { label: "Ranking", icon: Trophy },
}

type Tab = "chart" | "data" | "query"

interface Props {
  catalog: AnalyticsCatalog
  state: ExplorerState
  onChart: (chart: ExplorerState["chart"]) => void
  interaction?: ChartInteraction
}

function TypeSwitcher({ valid, current, chosen, onChart }: { valid: Set<ChartType>; current: ChartType; chosen: ExplorerState["chart"]; onChart: Props["onChart"] }) {
  return (
    <div role="group" aria-label="Chart type" className="flex flex-wrap gap-1">
      <button type="button" aria-pressed={chosen === "auto"} onClick={() => onChart("auto")} className={cn("inline-flex h-8 items-center gap-1.5 border px-2 text-xs font-medium touch:h-10", chosen === "auto" ? "border-brass bg-accent" : "border-border hover:bg-muted")}>
        Auto
      </button>
      {CHART_TYPES.filter((t) => valid.has(t)).map((t) => {
        const { icon: Icon, label } = CHART_META[t]
        const on = chosen === t || (chosen === "auto" && t === current)
        return (
          <button key={t} type="button" aria-pressed={chosen === t} aria-label={label} title={label} onClick={() => onChart(t)} className={cn("inline-flex h-8 items-center gap-1.5 border px-2 text-xs touch:h-10", on ? "border-brass bg-accent font-medium" : "border-border hover:bg-muted")}>
            <Icon className="size-3.5" aria-hidden="true" />
            <span className="hidden @lg:inline">{label}</span>
          </button>
        )
      })}
    </div>
  )
}

const TABS: { id: Tab; label: string }[] = [
  { id: "chart", label: "Chart" },
  { id: "data", label: "Raw data" },
  { id: "query", label: "Query" },
]

const LEGEND_TYPES: readonly ChartType[] = ["bar", "column", "line", "area", "radar", "histogram"]

const EMPTY: AnalyticsQueryResult = { columns: [], rows: [], drill: [], totals: {}, meta: { row_count: 0, truncated: false, elapsed_ms: 0, sql_ms: 0, cached: false } }

function Tabs({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  return (
    <div role="tablist" aria-label="Result views" className="flex border-b border-border">
      {TABS.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => onTab(t.id)} className={cn("-mb-px h-9 border-b-2 px-3 text-sm touch:h-11", tab === t.id ? "border-brass font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

function Exports({ result, chartTab, chartRef }: { result: AnalyticsQueryResult; chartTab: boolean; chartRef: RefObject<HTMLDivElement | null> }) {
  const image = (kind: "png" | "svg") => {
    const el = findChartSvg(chartRef.current)
    if (el) void (kind === "png" ? downloadPng(el, "explorer") : downloadSvg(el, "explorer"))
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button variant="ghost" size="sm" onClick={() => downloadBlob("explorer.csv", toCsv(result), "text/csv;charset=utf-8")}>
        <Download aria-hidden="true" /> CSV
      </Button>
      <Button variant="ghost" size="sm" disabled={!chartTab} onClick={() => image("png")}>
        <ImageDown aria-hidden="true" /> PNG
      </Button>
      <Button variant="ghost" size="sm" disabled={!chartTab} onClick={() => image("svg")}>
        <ImageDown aria-hidden="true" /> SVG
      </Button>
    </div>
  )
}

interface BodyProps {
  tab: Tab
  q: ReturnType<typeof useAnalyticsQuery>
  type: ChartType
  state: ExplorerState
  index: CatalogIndex
  data: SeriesData
  build: ReturnType<typeof buildOptionsFor>
  viz: Record<string, unknown>
  interaction?: ChartInteraction
  json: string
  chartRef: RefObject<HTMLDivElement | null>
}

function ChartView({ type, result, state, index, data, build, viz, interaction, chartRef }: BodyProps & { result: AnalyticsQueryResult }) {
  if (result.rows.length === 0) {
    return (
      <p role="status" className="grid h-72 place-items-center text-sm text-muted-foreground">
        No data for this selection. Try a wider date range or fewer filters.
      </p>
    )
  }
  return (
    <div ref={chartRef} className={type === "kpi" ? "h-40" : "h-[26rem]"}>
      {type === "kpi" ? (
        <KpiTile result={result} polarity={index.measure(state.measures[0])?.polarity ?? "neutral"} compare={state.compare} label="Result" format={build.format} />
      ) : (
        <ChartBody type={type} result={result} data={data} viz={viz} build={build} interaction={interaction} compare={state.compare} label="Explorer chart" />
      )}
    </div>
  )
}

function ResultBody(props: BodyProps) {
  const { tab, q, build, json } = props
  const result = q.data
  if (tab === "query") {
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          This is the exact request body of <code className="font-mono">POST /api/v1/analytics/query</code>. An MCP agent sends the same JSON.
        </p>
        <CodeSnippet code={json} label="query JSON" />
      </div>
    )
  }
  if (q.isPending) {
    return (
      <div className="h-80">
        <ChartSkeleton />
      </div>
    )
  }
  if (!result) return <QueryProblem error={q.error} onRetry={() => void q.refetch()} />
  if (tab === "data") {
    return (
      <div className="h-[28rem]">
        <DataTable result={result} build={build} pageSize={50} bars={false} label="Raw rows" />
      </div>
    )
  }
  return <ChartView {...props} result={result} />
}

function Footnote({ result }: { result: AnalyticsQueryResult }) {
  const { row_count: n, elapsed_ms: ms, cached, truncated, limit } = result.meta
  return (
    <p className="numeric text-xs text-muted-foreground">
      {n} {n === 1 ? "row" : "rows"} · {Math.round(ms)} ms{cached ? " · cached" : ""}
      {truncated ? ` · truncated at ${limit}` : ""}
    </p>
  )
}

function useResultModel(catalog: AnalyticsCatalog, state: ExplorerState, tab: Tab) {
  const query = useMemo(() => toQuery(state), [state])
  const q = useAnalyticsQuery(query)
  const index = useMemo(() => indexCatalog(catalog), [catalog])
  const result = q.data
  const type = effectiveChart(state, catalog, result ? result.rows.length : null)
  const viz = useMemo(() => ({ stacked: state.stacked }), [state.stacked])
  const format = useFormatOptions()
  const build = useMemo(() => buildOptionsFor(index, viz, format), [index, viz, format])
  const data = useSeriesData(result ?? EMPTY, build)
  const legend = tab === "chart" && result && LEGEND_TYPES.includes(type) ? legendItems(data, viz) : undefined
  return { query, q, index, type, viz, build, data, legend }
}

/** Results of the explorer: the chart (with type switcher), the raw rows (CSV) and the query JSON an agent would send. */
export function ResultPanel({ catalog, state, onChart, interaction }: Props) {
  const [tab, setTab] = useState<Tab>("chart")
  const chartRef = useRef<HTMLDivElement>(null)
  const { query, q, index, type, viz, build, data, legend } = useResultModel(catalog, state, tab)
  const result = q.data
  return (
    <section aria-label="Results" className="@container min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs tab={tab} onTab={setTab} />
        {result && <Exports result={result} chartTab={tab === "chart"} chartRef={chartRef} />}
      </div>
      {tab === "chart" && <TypeSwitcher valid={validTypes(state, catalog)} current={type} chosen={state.chart} onChart={onChart} />}
      <div className={cn("border border-border bg-card p-3 shadow-paper", q.isFetching && result && "opacity-80")} aria-busy={q.isFetching}>
        <ResultBody tab={tab} q={q} type={type} state={state} index={index} data={data} build={build} viz={viz} interaction={interaction} json={JSON.stringify(query, null, 2)} chartRef={chartRef} />
      </div>
      {legend && <ChartLegend items={legend} />}
      {result && <Footnote result={result} />}
    </section>
  )
}

function QueryProblem({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const p = describeQueryError(error)
  return (
    <div role="alert" className="grid h-64 place-content-center justify-items-center gap-1.5 text-center">
      <p className="font-display font-medium text-oxblood">{p.title}</p>
      <p className="max-w-md text-sm text-muted-foreground">{p.hint}</p>
      {p.retryable && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  )
}
