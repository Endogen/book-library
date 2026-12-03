"use client"

import { Redo2, SlidersHorizontal, Undo2 } from "lucide-react"
import { useCallback, useMemo, useState } from "react"
import { EmptyState } from "@/components/codex/EmptyState"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useHydrated } from "@/hooks/use-hydrated"
import { useAnalyticsCatalog, useAnalyticsQuery } from "@/lib/api/analytics"
import { DrillSheet } from "../drill/drill-sheet"
import { drillScope } from "../model/drill"
import { markTarget } from "../model/mark-target"
import { useFormatOptions } from "../shell/use-format-options"
import { toQuery } from "../model/explorer-state"
import { buildOptionsFor, indexCatalog } from "../model/catalog-index"
import { useSeriesData } from "../widgets/chart-body"
import type { BookListRequest } from "../widgets/host"
import { Builder } from "./builder"
import { ResultPanel } from "./result-panel"
import { SaveToDashboard } from "./save-to-dashboard"
import { useExplorer } from "./use-explorer"

/** `/analytics/explore`: build a query by pointing and clicking, see it as a chart, a table or JSON, save it to a dashboard. */
export function ExplorerPage() {
  const hydrated = useHydrated()
  const catalog = useAnalyticsCatalog()
  if (!hydrated || catalog.isPending) return <div className="h-96 animate-pulse bg-muted/50" aria-busy="true" aria-label="Loading explorer" />
  if (catalog.isError) return <EmptyState role="alert" title="The explorer could not start" description="The field catalog did not load. Check the connection and reload." />
  return <Explorer catalog={catalog.data} />
}

function Explorer({ catalog }: { catalog: NonNullable<ReturnType<typeof useAnalyticsCatalog>["data"]> }) {
  const explorer = useExplorer()
  const { state, change } = explorer
  const [drill, setDrill] = useState<BookListRequest | null>(null)
  const [panel, setPanel] = useState(false)
  const query = useMemo(() => toQuery(state), [state])
  // Shares the result with ResultPanel through the query cache (same key), so marks can be resolved to filters here.
  const result = useAnalyticsQuery(query).data
  const index = useMemo(() => indexCatalog(catalog), [catalog])
  const format = useFormatOptions()
  const build = useMemo(() => buildOptionsFor(index, { stacked: state.stacked }, format), [index, state.stacked, format])
  const data = useSeriesData(result ?? { columns: [], rows: [], drill: [], totals: {}, meta: { row_count: 0, truncated: false, elapsed_ms: 0, sql_ms: 0, cached: false } }, build)
  const onMark = useCallback(
    (e: { row: number }) => {
      if (!result) return
      const target = markTarget(result, data, e.row, build)
      if (target) setDrill({ title: target.label, scope: drillScope(query, target.filter, result.meta.date_range) })
    },
    [result, data, query, build],
  )
  const interaction = useMemo(() => ({ onMark }), [onMark])
  const builder = <Builder catalog={catalog} state={state} onChange={change} />
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow mb-1">Tool</p>
          <h1 className="font-display text-headline leading-tight font-medium">Explorer</h1>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">Ask the library a question. Pick what to measure and how to group it; the chart, the numbers and the query behind them update as you go.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="ghost" size="sm" onClick={explorer.undo} disabled={!explorer.canUndo} aria-label="Undo last change">
            <Undo2 aria-hidden="true" /> Undo
          </Button>
          <Button variant="ghost" size="sm" onClick={explorer.redo} disabled={!explorer.canRedo} aria-label="Redo">
            <Redo2 aria-hidden="true" />
          </Button>
          <SaveToDashboard state={state} catalog={catalog} rows={result ? result.rows.length : null} />
          <Button variant="outline" size="sm" className="xl:hidden" onClick={() => setPanel(true)}>
            <SlidersHorizontal aria-hidden="true" /> Builder
          </Button>
        </div>
      </header>
      <div className="grid gap-6 xl:grid-cols-[19rem_minmax(0,1fr)]">
        <aside aria-label="Query builder" className="hidden self-start border border-border bg-card p-4 shadow-paper xl:sticky xl:top-20 xl:block xl:max-h-[calc(100dvh-6rem)] xl:overflow-y-auto">
          {builder}
        </aside>
        <ResultPanel catalog={catalog} state={state} onChart={(chart) => change((s) => ({ ...s, chart }))} interaction={interaction} />
      </div>
      <Sheet open={panel} onOpenChange={setPanel}>
        <SheetContent side="left" className="gap-3 overflow-y-auto data-[side=left]:w-full">
          <SheetHeader>
            <SheetTitle className="font-display">Query builder</SheetTitle>
          </SheetHeader>
          <div className="px-4 pb-6">{builder}</div>
        </SheetContent>
      </Sheet>
      <DrillSheet request={drill} onClose={() => setDrill(null)} />
    </div>
  )
}
