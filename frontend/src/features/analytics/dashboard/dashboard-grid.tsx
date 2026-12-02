"use client"

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react"
import type { Widget } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import { fitLayouts, rowsForHeight } from "../model/fit-layout"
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

/** Widgets whose height follows their content (the stored height is only a starting guess). */
const isFit = (widget: Pick<Widget, "type">) => widget.type === "insight" || widget.type === "text"

const cssPx = (style: CSSStyleDeclaration, name: string) => Number.parseFloat(style.getPropertyValue(name))

/** A content-sized cell: reports how many grid rows its content needs, whenever that changes. */
function FitCell({ widget, onRows, children }: { widget: Widget; onRows: (id: string, rows: number) => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const cell = ref.current
    const grid = cell?.parentElement
    if (!cell || !grid) return
    const measure = () => {
      const style = getComputedStyle(grid)
      const row = cssPx(style, "--row")
      const gap = cssPx(style, "--gap")
      if (Number.isFinite(row) && Number.isFinite(gap)) onRows(widget.id, rowsForHeight(cell.getBoundingClientRect().height, row, gap))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(cell)
    return () => observer.disconnect()
  }, [widget.id, onRows])
  return (
    <div ref={ref} className="a-cell" data-fit="true" data-compact={compact(widget)} data-widget={widget.id} style={cellStyle(widget)}>
      {children}
    </div>
  )
}

/** View mode: content-sized widgets get the rows their content needs and the rest of the grid settles around them. */
function useFittedWidgets(widgets: Widget[], enabled: boolean) {
  const [rows, setRows] = useState<Record<string, number>>({})
  const onRows = useCallback((id: string, needed: number) => setRows((prev) => (prev[id] === needed ? prev : { ...prev, [id]: needed })), [])
  const fitted = useMemo(() => {
    if (!enabled) return widgets
    const layouts = fitLayouts(widgets.map((w) => ({ id: w.id, ...w.layout })), rows)
    return widgets.map((w) => {
      const next = layouts.find((l) => l.id === w.id)
      return next ? { ...w, layout: { ...w.layout, x: next.x, y: next.y, w: next.w, h: next.h } } : w
    })
  }, [widgets, rows, enabled])
  return { fitted, onRows }
}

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
  const { fitted, onRows } = useFittedWidgets(widgets, !cell)
  return (
    <div className={cn("a-grid", className)} data-editing={editing ? "true" : undefined}>
      {inOrder(fitted, domOrder).map((widget, i) => {
        const content = <WidgetView widget={widget} host={host} order={i} chrome={chrome?.(widget)} />
        if (cell) return cell(widget, content)
        if (isFit(widget))
          return (
            <FitCell key={widget.id} widget={widget} onRows={onRows}>
              {content}
            </FitCell>
          )
        return (
          <div key={widget.id} className="a-cell" data-compact={compact(widget)} data-widget={widget.id} style={cellStyle(widget)}>
            {content}
          </div>
        )
      })}
      {extra}
    </div>
  )
}
