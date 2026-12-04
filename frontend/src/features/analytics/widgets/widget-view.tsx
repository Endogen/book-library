"use client"

import { useMemo, useRef, useState, type ReactNode } from "react"
import { useAnalyticsQuery, useQueryAccess } from "@/lib/api/analytics"
import type { AnalyticsQuery, AnalyticsQueryResult, ResolvedQuery, Widget } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import { DataTable } from "../charts/data-table"
import type { ChartInteraction } from "../charts/kit"
import { RowCover } from "../charts/leaderboard"
import { buildOptionsFor } from "../model/catalog-index"
import { dimensionColumns, measureColumns, type SeriesData } from "../model/chart-data"
import { drillScope } from "../model/drill"
import { selectedMarks } from "../model/cross-filter"
import { fromQuery, serializeExplorer, type ChartType } from "../model/explorer-state"
import { isIssueQuery } from "../model/issue"
import type { Localization } from "../model/format"
import { markFilters, markTarget } from "../model/mark-target"
import { OWNER_ONLY_PROBLEM, describeQueryError } from "../model/query-error"
import { readSparkline, resolveWidgetQuery, sparkQuery } from "../model/widget-query"
import { useFormatOptions } from "../shell/use-format-options"
import { ChartBody, legendItems, useSeriesData } from "./chart-body"
import { WidgetFrame, type FrameState } from "./frame"
import type { WidgetHost } from "./host"
import { InsightList } from "./insight-cards"
import { KpiTile } from "./kpi-tile"
import { TextWidget } from "./text-widget"
import { WidgetMenu, type ViewMode } from "./widget-menu"

export interface WidgetViewProps {
  widget: Widget
  host: WidgetHost
  /** Extra header controls (edit-mode buttons). */
  chrome?: ReactNode
  className?: string
  /** Stagger index for the enter animation. */
  order?: number
}

const LEGEND_TYPES: readonly string[] = ["bar", "column", "line", "area", "radar", "histogram"]
const num = (v: unknown, fallback: number) => (typeof v === "number" ? v : fallback)

export const exploreHrefFor = (query: AnalyticsQuery | undefined, type: ChartType): string | null => (query ? `/analytics/explore?${serializeExplorer({ ...fromQuery(query), chart: type }).toString()}` : null)

const legendFor = (widget: Widget, data: SeriesData) => (LEGEND_TYPES.includes(widget.type) ? legendItems(data, widget.viz) : undefined)

function frameState(widget: Widget, result: AnalyticsQueryResult): FrameState {
  const empty = result.rows.length === 0
  const issue = isIssueQuery(widget)
  const zero = !empty && measureColumns(result).every((m) => result.rows.every((r) => !r[m.key]))
  if (issue && (empty || zero) && widget.type !== "kpi") return "clear"
  return empty && widget.type !== "kpi" ? "empty" : "ready"
}

interface ResultViewProps extends WidgetViewProps {
  result: AnalyticsQueryResult
  query: AnalyticsQuery
  refreshing: boolean
}

/** Chart data plus the mark interaction (cross-filter, menu, drill-down) of one loaded widget. */
function useWidgetModel({ widget, host, result, query }: Pick<ResultViewProps, "widget" | "host" | "result" | "query">) {
  const format = useFormatOptions()
  const build = useMemo(() => buildOptionsFor(host.index, widget.viz, format), [host.index, widget.viz, format])
  const data = useSeriesData(result, build)
  const filters = useMemo(() => markFilters(result, data), [result, data])
  const selected = useMemo(() => selectedMarks(host.cross, widget.id, filters), [host.cross, widget.id, filters])
  const onMark = host.onMark
  const interaction = useMemo<ChartInteraction>(
    () => ({
      selected,
      onMark: onMark
        ? (e) => {
            const target = markTarget(result, data, e.row, build)
            if (target) onMark({ widget, target, scope: drillScope(query, target.filter, result.meta.date_range), kind: e.kind, x: e.x, y: e.y, additive: e.additive })
          }
        : undefined,
    }),
    [selected, onMark, result, data, widget, query, build],
  )
  return { build, data, selected, interaction }
}

/** The loaded widget: builds the chart data once, wires marks to cross-filter / drill-down and the menu. */
function ResultView(props: ResultViewProps) {
  const { widget, host, result, query, refreshing, chrome, className, order } = props
  const [view, setView] = useState<ViewMode>("chart")
  const bodyRef = useRef<HTMLDivElement>(null)
  const { build, data, selected, interaction } = useWidgetModel(props)
  const type = widget.type as ChartType
  const kpi = widget.type === "kpi"
  return (
    <WidgetFrame
      title={widget.title}
      description={widget.description}
      state={frameState(widget, result)}
      refreshing={refreshing}
      selected={selected.size > 0}
      legend={legendFor(widget, data)}
      flush={view === "table" || type === "table" || type === "pivot"}
      clearMessage="No books need attention here."
      footer={result.meta.truncated ? `Showing the first ${result.meta.limit ?? result.rows.length} rows.` : undefined}
      className={cn("a-widget", className)}
      order={order}
      actions={
        <>
          {chrome}
          {!chrome && <WidgetMenu title={widget.title} result={result} view={view} onView={setView} chartRoot={() => bodyRef.current} exploreHref={exploreHrefFor(widget.query, type)} onFocus={host.onFocus ? () => host.onFocus?.(widget.id) : undefined} canTable={!kpi} />}
        </>
      }
    >
      <div ref={bodyRef} className="h-full min-h-0">
        {kpi ? (
          <KpiBody widget={widget} host={host} result={result} query={query} format={build.format} />
        ) : view === "table" ? (
          <DataTable result={result} build={build} pageSize={25} bars={false} interaction={interaction} label={`${widget.title} (table)`} />
        ) : (
          <ChartBody type={type} result={result} data={data} viz={widget.viz} build={build} interaction={interaction} compare={(query as ResolvedQuery).compare ?? null} label={widget.title} lead={leadFor(widget, result)} />
        )}
      </div>
    </WidgetFrame>
  )
}

function leadFor(widget: Widget, result: AnalyticsQueryResult) {
  const dim = dimensionColumns(result)[0]
  if (widget.type !== "leaderboard" || !dim || !COVER_DIMENSIONS.has(dim.key) || widget.viz.covers === false) return undefined
  const Lead = (row: number, label: string) => <RowCover request={{ filter: result.drill[row] }} fallback={label} />
  return Lead
}

/** Dimensions whose rows are people / groups of books, where "the first book's cover" is a fair picture. */
const COVER_DIMENSIONS: ReadonlySet<string> = new Set(["author", "series", "publisher"])

const trendValues = (data: AnalyticsQueryResult | undefined, key: string | undefined): (number | null)[] | null =>
  data && key ? data.rows.map((r) => (typeof r[key] === "number" ? r[key] : null)) : null

function KpiBody({ widget, host, result, query, format }: { widget: Widget; host: WidgetHost; result: AnalyticsQueryResult; query: AnalyticsQuery; format?: Localization }) {
  const spark = readSparkline(widget.viz)
  const trend = useAnalyticsQuery(spark ? sparkQuery(query, spark) : { measures: [], dimensions: [] }, { enabled: spark !== null })
  const m = measureColumns(result)[0]
  const values = trendValues(trend.data, m?.key)
  const drill = result.drill[0]
  return (
    <KpiTile
      result={result}
      polarity={host.index.measure(m?.key ?? "")?.polarity ?? "neutral"}
      compare={(query as ResolvedQuery).compare ?? null}
      spark={values}
      issue={isIssueQuery(widget)}
      label={widget.title}
      format={format}
      onOpen={host.onOpenBooks && drill ? () => host.onOpenBooks?.({ title: widget.title, scope: drillScope(query, drill, result.meta.date_range) }) : undefined}
    />
  )
}

function QueryView(props: WidgetViewProps) {
  const { widget, host } = props
  const query = useMemo(() => resolveWidgetQuery(widget, host.ctx), [widget, host.ctx])
  const q = useAnalyticsQuery(query)
  const access = useQueryAccess(query)
  if (access.blockedBy.length > 0) {
    return (
      <WidgetFrame title={widget.title} state="error" problem={OWNER_ONLY_PROBLEM} className={props.className} actions={props.chrome}>
        {null}
      </WidgetFrame>
    )
  }
  if (q.isPending) {
    return (
      <WidgetFrame title={widget.title} state="loading" className={props.className} actions={props.chrome}>
        {null}
      </WidgetFrame>
    )
  }
  if (q.isError && !q.data) {
    return (
      <WidgetFrame title={widget.title} state="error" problem={describeQueryError(q.error)} onRetry={() => void q.refetch()} className={props.className} actions={props.chrome}>
        {null}
      </WidgetFrame>
    )
  }
  return <ResultView {...props} result={q.data as AnalyticsQueryResult} query={query} refreshing={q.isFetching} />
}

function StaticView({ widget, chrome, className, order }: WidgetViewProps) {
  const body =
    widget.type === "text" ? (
      <TextWidget markdown={typeof widget.viz.markdown === "string" ? widget.viz.markdown : ""} />
    ) : (
      <InsightList kinds={Array.isArray(widget.viz.kinds) ? (widget.viz.kinds as string[]) : undefined} limit={num(widget.viz.limit, 6)} columns={widget.layout.w >= 6} />
    )
  return (
    <WidgetFrame title={widget.title} state="ready" actions={chrome} className={cn("a-widget", className)} order={order}>
      <div className="h-full min-h-0 overflow-y-auto">
        {body}
      </div>
    </WidgetFrame>
  )
}

/** One dashboard widget: runs its query (with the dashboard's filters merged in) and draws it. */
export function WidgetView(props: WidgetViewProps) {
  return props.widget.type === "text" || props.widget.type === "insight" ? <StaticView {...props} /> : <QueryView {...props} />
}
