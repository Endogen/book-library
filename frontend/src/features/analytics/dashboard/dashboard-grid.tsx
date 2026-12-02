"use client"

import type { CSSProperties, ReactNode } from "react"
import type { Widget } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import { WidgetView } from "../widgets/widget-view"
import type { WidgetHost } from "../widgets/host"

/** Reading order: top to bottom, left to right (the order narrow layouts stack in). */
export const readingOrder = (widgets: Widget[]): Widget[] => [...widgets].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x)

/** Columns a widget spans on the 6-column tablet layout. */
const span6 = (w: number) => (w <= 6 ? 3 : 6)

export const cellStyle = (widget: Pick<Widget, "layout">): CSSProperties =>
  ({
    "--x": widget.layout.x + 1,
    "--y": widget.layout.y + 1,
    "--w": widget.layout.w,
    "--h": widget.layout.h,
    "--span6": span6(widget.layout.w),
  }) as CSSProperties

/** KPI-sized widgets pair up on phones. */
export const compact = (widget: Pick<Widget, "layout">) => widget.layout.w <= 4 && widget.layout.h <= 3

export interface DashboardGridProps {
  widgets: Widget[]
  host: WidgetHost
  /** Per-widget header controls (edit mode). */
  chrome?: (widget: Widget) => ReactNode
  /** Wraps each cell (edit mode adds drag / resize handles). */
  cell?: (widget: Widget, content: ReactNode) => ReactNode
  editing?: boolean
  /** Fixed DOM order (widget ids). Edit mode keeps it while dragging so nodes never move under the pointer. */
  domOrder?: readonly string[]
  /** Extra grid children (the drop ghost in edit mode). */
  extra?: ReactNode
  className?: string
}

const inOrder = (widgets: Widget[], domOrder: readonly string[] | undefined): Widget[] =>
  domOrder ? [...widgets].sort((a, b) => domOrder.indexOf(a.id) - domOrder.indexOf(b.id)) : readingOrder(widgets)

export function DashboardGrid({ widgets, host, chrome, cell, editing, domOrder, extra, className }: DashboardGridProps) {
  return (
    <div className={cn("a-grid", className)} data-editing={editing ? "true" : undefined}>
      {inOrder(widgets, domOrder).map((widget, i) => {
        const content = <WidgetView widget={widget} host={host} order={i} chrome={chrome?.(widget)} />
        return cell ? (
          cell(widget, content)
        ) : (
          <div key={widget.id} className="a-cell" data-compact={compact(widget)} data-widget={widget.id} style={cellStyle(widget)}>
            {content}
          </div>
        )
      })}
      {extra}
    </div>
  )
}
