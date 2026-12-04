"use client"

import dynamic from "next/dynamic"
import Link from "next/link"
import { useCallback, useMemo, useState } from "react"
import { EmptyState } from "@/components/codex/EmptyState"
import { useHydrated } from "@/hooks/use-hydrated"
import { buttonVariants } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { useAnalyticsCatalog, useDashboards } from "@/lib/api/analytics"
import { useAuth } from "@/lib/api/hooks"
import type { Dashboard } from "@/lib/api/schemas/analytics"
import { andGroups } from "@/lib/filters/group"
import { DrillSheet } from "../drill/drill-sheet"
import { MarkMenu, type MarkMenuState } from "../drill/mark-menu"
import { FilterBar } from "../filters/filter-bar"
import { indexCatalog } from "../model/catalog-index"
import { chartChoiceFor, fromQuery, serializeExplorer } from "../model/explorer-state"
import type { QueryContext } from "../model/widget-query"
import { findDashboard } from "../shell/paths"
import { useViewState } from "../shell/use-view-state"
import type { BookListRequest, WidgetHost, WidgetMarkEvent } from "../widgets/host"
import { ChartSkeleton } from "../widgets/frame"
import { WidgetView } from "../widgets/widget-view"
import { DashboardGrid } from "./dashboard-grid"
import { DashboardToolbar } from "./dashboard-toolbar"
import { useDashboardEditor } from "../edit/use-dashboard-editor"
import { prune } from "../model/filter-model"

/** Edit mode (drag, gallery, widget builder) is only needed by the owner who switches it on, so it loads on demand. */
const EditCanvas = dynamic(() => import("../edit/edit-canvas").then((m) => m.EditCanvas), { ssr: false, loading: () => <GridSkeleton /> })

function GridSkeleton() {
  return (
    <div className="a-grid" aria-busy="true" aria-label="Loading dashboard">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="a-cell" data-compact="true" style={{ "--h": 3, "--span6": 3, "--w": 3, "--x": i * 3 + 1, "--y": 1 } as React.CSSProperties}>
          <div className="h-full border border-border bg-card p-3">
            <ChartSkeleton />
          </div>
        </div>
      ))}
    </div>
  )
}

function exploreFor(event: WidgetMarkEvent): string | null {
  const q = event.widget.query
  if (!q) return null
  return `/analytics/explore?${serializeExplorer({ ...fromQuery({ ...q, filter: event.scope.filter }), chart: chartChoiceFor(event.widget.type) }).toString()}`
}

/** One dashboard in view mode: filter bar, widgets, cross-filtering, drill-down sheet and the focused-widget dialog. */
export function DashboardView({ dashboard: server }: { dashboard: Dashboard }) {
  const editor = useDashboardEditor(server)
  const dashboard = editor.dashboard
  const { authenticated } = useAuth()
  const [gallery, setGallery] = useState(false)
  const catalog = useAnalyticsCatalog()
  const index = useMemo(() => indexCatalog(catalog.data), [catalog.data])
  const [view, actions] = useViewState()
  const [drill, setDrill] = useState<BookListRequest | null>(null)
  const [menu, setMenu] = useState<MarkMenuState | null>(null)
  const ctx = useMemo<QueryContext>(
    () => ({ filter: andGroups(prune(dashboard.global_filter), view.filter), range: view.range, defaultRange: dashboard.date_range ?? null, compare: view.compare, cross: view.cross }),
    [dashboard.global_filter, dashboard.date_range, view],
  )
  const { toggleCross, focusWidget } = actions
  const onMark = useCallback(
    (e: WidgetMarkEvent) => {
      const entry = { id: `${e.widget.id}:${e.target.label}`, widget: e.widget.id, label: e.target.label, filter: e.target.filter }
      if (e.kind === "select") return toggleCross(entry, e.additive)
      setMenu({ event: e, selected: view.cross.some((c) => c.id === entry.id) })
    },
    [toggleCross, view.cross],
  )
  const host = useMemo<WidgetHost>(() => ({ ctx, index, cross: view.cross, onMark, onOpenBooks: setDrill, onFocus: focusWidget }), [ctx, index, view.cross, onMark, focusWidget])
  const focused = dashboard.widgets.find((w) => w.id === view.widget)
  return (
    <div className="space-y-4">
      <DashboardToolbar editor={editor} catalog={catalog.data ?? null} canEdit={authenticated} onAdd={() => setGallery(true)} />
      <FilterBar
        catalog={catalog.data ?? null}
        filter={view.filter}
        onFilter={actions.setFilter}
        range={view.range}
        defaultRange={dashboard.date_range}
        onRange={actions.setRange}
        compare={view.compare}
        onCompare={actions.setCompare}
        cross={view.cross}
        onRemoveCross={actions.removeCross}
        onClear={actions.clearFilters}
        stored={dashboard.global_filter}
      />
      {editor.active ? (
        <EditCanvas editor={editor} catalog={catalog.data ?? null} host={host} galleryOpen={gallery} onGalleryOpen={setGallery} />
      ) : dashboard.widgets.length === 0 ? (
        <EmptyState title="This dashboard is empty" description={authenticated ? "Choose “Edit dashboard” to add widgets." : "Sign in as the owner to add widgets."} />
      ) : (
        <DashboardGrid widgets={dashboard.widgets} host={host} />
      )}
      <DrillSheet request={drill} onClose={() => setDrill(null)} />
      <MarkMenu
        state={menu}
        onClose={() => setMenu(null)}
        onFilter={(e) => toggleCross({ id: `${e.widget.id}:${e.target.label}`, widget: e.widget.id, label: e.target.label, filter: e.target.filter })}
        onList={(e) => setDrill({ title: `${e.widget.title}: ${e.target.label}`, scope: e.scope })}
        exploreHref={exploreFor}
      />
      <Dialog open={!!focused} onOpenChange={(open) => !open && focusWidget(null)}>
        <DialogContent className="h-[min(86vh,52rem)] w-[min(96vw,78rem)] max-w-none sm:max-w-none">
          <DialogTitle className="sr-only">{focused?.title}</DialogTitle>
          <DialogDescription className="sr-only">Full-screen view of the widget</DialogDescription>
          {focused && <WidgetView widget={focused} host={{ ...host, onFocus: undefined }} className="border-0 bg-transparent shadow-none" />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Resolves the route's dashboard key (slug, id, or none for the default) and renders it. */
export function DashboardPage({ dashboardKey }: { dashboardKey?: string }) {
  const list = useDashboards()
  // The rail loads the same query before this page hydrates; show the server's skeleton until React owns the page.
  const hydrated = useHydrated()
  if (!hydrated || list.isPending) return <GridSkeleton />
  if (list.isError) {
    return <EmptyState role="alert" title="Dashboards could not be loaded" description="Check the connection and try again." action={<button type="button" className={buttonVariants({ variant: "outline" })} onClick={() => void list.refetch()}>Retry</button>} />
  }
  const dashboard = findDashboard(list.data, dashboardKey)
  if (!dashboard) {
    return <EmptyState title="No such dashboard" description="It may have been deleted." action={<Link href="/analytics" className={buttonVariants({ variant: "outline" })}>Back to analytics</Link>} />
  }
  return <DashboardView key={dashboard.id} dashboard={dashboard} />
}
