"use client"

import { useMemo, useState } from "react"
import { toast } from "sonner"
import { EmptyState } from "@/components/codex/EmptyState"
import { Button } from "@/components/ui/button"
import type { AnalyticsCatalog, Widget } from "@/lib/api/schemas/analytics"
import { appendWidget, duplicateWidget, growWidget, nudgeWidget, removeWidget, reorderWidget, resizeWidget, stepWidth } from "../model/dashboard-edit"
import { placeWidget, type NewWidget } from "../model/widget-factory"
import type { WidgetHost } from "../widgets/host"
import { EditGrid } from "./edit-grid"
import type { DashboardEditor } from "./use-dashboard-editor"
import type { WidgetEditActions } from "./widget-chrome"
import { WidgetEditor } from "./widget-editor"
import { WidgetGallery } from "./widget-gallery"

type Apply = (update: (widgets: Widget[]) => Widget[]) => void

function useWidgetActions(editor: DashboardEditor, apply: Apply, configure: (id: string | null) => void): WidgetEditActions {
  const { widgets } = editor.dashboard
  const { undo } = editor
  return useMemo<WidgetEditActions>(() => {
    const find = (id: string) => widgets.find((w) => w.id === id)
    return {
      configure,
      duplicate: (id) => apply((ws) => duplicateWidget(ws, id)),
      remove: (id) => {
        const name = find(id)?.title || "Widget"
        apply((ws) => removeWidget(ws, id))
        toast(`Deleted “${name}”`, { action: { label: "Undo", onClick: undo } })
      },
      reorder: (id, dir) => apply((ws) => reorderWidget(ws, id, dir)),
      width: (id, dir) => apply((ws) => resizeWidget(ws, id, stepWidth(ws.find((w) => w.id === id)?.layout.w ?? 6, dir), ws.find((w) => w.id === id)?.layout.h ?? 6)),
      height: (id, dir) => apply((ws) => growWidget(ws, id, 0, dir)),
      nudge: (id, dx, dy) => apply((ws) => nudgeWidget(ws, id, dx, dy)),
      grow: (id, dw, dh) => apply((ws) => growWidget(ws, id, dw, dh)),
    }
  }, [widgets, apply, configure, undo])
}

interface Props {
  editor: DashboardEditor
  catalog: AnalyticsCatalog | null
  host: WidgetHost
  galleryOpen: boolean
  onGalleryOpen: (open: boolean) => void
}

/** Edit mode of the dashboard body: the draggable grid, the widget gallery and the widget configuration sheet. */
export function EditCanvas({ editor, catalog, host, galleryOpen, onGalleryOpen }: Props) {
  const [configuring, setConfiguring] = useState<string | null>(null)
  const { dashboard, edit } = editor
  const apply = useMemo<Apply>(() => (update) => edit((d) => ({ ...d, widgets: update(d.widgets) })), [edit])
  const actions = useWidgetActions(editor, apply, setConfiguring)
  const add = (spec: NewWidget) => {
    const widget = placeWidget(dashboard.widgets, spec)
    apply((ws) => appendWidget(ws, widget))
    setConfiguring(widget.id)
  }
  // Marks, drill-downs and full screen are paused while editing: clicks should select, not filter.
  const editHost = useMemo<WidgetHost>(() => ({ ...host, onMark: undefined, onOpenBooks: undefined, onFocus: undefined }), [host])
  return (
    <>
      {dashboard.widgets.length === 0 ? (
        <EmptyState title="This dashboard is empty" description="Add a widget, or start from a template when you create a dashboard." action={<Button onClick={() => onGalleryOpen(true)}>Add widget</Button>} />
      ) : (
        <EditGrid widgets={dashboard.widgets} host={editHost} actions={actions} onLayout={(next) => apply(() => next)} />
      )}
      <WidgetGallery open={galleryOpen} onOpenChange={onGalleryOpen} onAdd={add} />
      <WidgetEditor
        widget={dashboard.widgets.find((w) => w.id === configuring) ?? null}
        catalog={catalog}
        onClose={() => setConfiguring(null)}
        onApply={(next) => {
          apply((ws) => ws.map((w) => (w.id === next.id ? { ...next, layout: w.layout } : w)))
          setConfiguring(null)
        }}
      />
    </>
  )
}
