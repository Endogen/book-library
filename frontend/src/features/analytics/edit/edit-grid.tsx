"use client"

import { useMemo, type CSSProperties, type PointerEvent, type ReactNode } from "react"
import type { Widget } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import { cellStyle, compact, DashboardGrid, readingOrder } from "../dashboard/dashboard-grid"
import type { WidgetHost } from "../widgets/host"
import { EditChrome, type WidgetEditActions } from "./widget-chrome"
import { useGridDrag, type DragView } from "./use-grid-drag"

interface Props {
  widgets: Widget[]
  host: WidgetHost
  actions: WidgetEditActions
  /** Commit a new layout (an undoable edit). */
  onLayout: (next: Widget[]) => void
}

function ResizeHandle({ title, onDown }: { title: string; onDown: (e: PointerEvent<HTMLElement>) => void }) {
  return (
    <span
      aria-hidden="true"
      title={`Drag to resize ${title}`}
      onPointerDown={onDown}
      className="absolute right-0 bottom-0 z-20 hidden size-5 cursor-nwse-resize touch-none items-end justify-end text-brass-text min-[1100px]:flex touch:size-11"
    >
      <svg viewBox="0 0 12 12" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.4">
        <path d="M11 4 4 11M11 8 8 11" />
      </svg>
    </span>
  )
}

function liftStyle(widget: Widget, drag: DragView | null, base: Widget | undefined): CSSProperties {
  const lifted = drag?.kind === "move" && drag.id === widget.id
  return { ...cellStyle(lifted && base ? base : widget), ...(lifted ? { transform: `translate(${drag.dx}px, ${drag.dy}px)`, zIndex: 30 } : {}) }
}

/** The dashboard grid in edit mode: drag handles, resize corners, a drop ghost and live reflow. */
export function EditGrid({ widgets, host, actions, onLayout }: Props) {
  const { begin, dragging, preview } = useGridDrag(widgets, onLayout)
  const domOrder = useMemo(() => readingOrder(widgets).map((w) => w.id), [widgets])
  const ghost = dragging?.kind === "move" ? preview.find((w) => w.id === dragging.id) : undefined
  const cell = (widget: Widget, content: ReactNode) => (
    <div
      key={widget.id}
      className={cn("a-cell a-edit-cell relative", dragging?.id === widget.id && "a-lifted")}
      data-widget={widget.id}
      data-compact={compact(widget)}
      data-dragging={dragging?.kind === "move" && dragging.id === widget.id ? "true" : undefined}
      style={liftStyle(widget, dragging, widgets.find((w) => w.id === widget.id))}
    >
      {content}
      <ResizeHandle title={widget.title || "widget"} onDown={(e) => begin(e, widget.id, "resize")} />
    </div>
  )
  return (
    <DashboardGrid
      editing
      widgets={preview}
      host={host}
      domOrder={domOrder}
      chrome={(w) => <EditChrome widget={w} actions={actions} onDragStart={(e) => begin(e, w.id, "move")} />}
      cell={cell}
      extra={ghost && <div aria-hidden="true" className="a-cell" data-ghost="true" style={cellStyle(ghost)} />}
    />
  )
}
