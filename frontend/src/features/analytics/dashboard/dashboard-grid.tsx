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

/**
 * Widgets whose height follows their content (the stored height is only a starting guess):
 * "content" ones are as tall as what they hold, "table" ones keep their stored height as a ceiling and give back
 * the rows their table does not use.
 */
type FitMode = "content" | "table"
const fitMode = (widget: Pick<Widget, "type">): FitMode | null =>
  widget.type === "insight" || widget.type === "text" ? "content" : widget.type === "table" || widget.type === "pivot" ? "table" : null

/** A table never shrinks below its title bar, header row and one body row. */
const MIN_TABLE_ROWS = 3

const cssPx = (style: CSSStyleDeclaration, name: string) => Number.parseFloat(style.getPropertyValue(name))

/** Pixels the widget's content needs: the cell itself, or (tables) the cell minus the empty room under the table. */
function neededHeight(cell: HTMLElement, mode: FitMode): number {
  const height = cell.getBoundingClientRect().height
  if (mode === "content") return height
  const body = cell.querySelector<HTMLElement>("[data-fit-body]")
  const table = body?.querySelector("table")
  return body && table ? height - (body.clientHeight - table.getBoundingClientRect().height) : height
}

/** The height (px) of `rows` grid rows. */
const rowsPx = (rows: number, row: number, gap: number) => rows * row + (rows - 1) * gap

/**
 * A content-sized cell: reports how many grid rows its content needs, whenever that changes. A table's cell is also
 * given the exact pixel height of its content (never above the stored height), so no empty strip is left under it.
 */
function FitCell({ widget, mode, cap, onRows, children }: { widget: Widget; mode: FitMode; cap: number; onRows: (id: string, rows: number) => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number | undefined>(undefined)
  useLayoutEffect(() => {
    const cell = ref.current
    const grid = cell?.parentElement
    if (!cell || !grid) return
    const measure = () => {
      const style = getComputedStyle(grid)
      const row = cssPx(style, "--row")
      const gap = cssPx(style, "--gap")
      if (!Number.isFinite(row) || !Number.isFinite(gap)) return
      const needed = neededHeight(cell, mode)
      if (mode === "content") return onRows(widget.id, rowsForHeight(needed, row, gap))
      const px = Math.min(rowsPx(cap, row, gap), Math.max(rowsPx(MIN_TABLE_ROWS, row, gap), Math.ceil(needed)))
      setHeight((prev) => (prev !== undefined && Math.abs(prev - px) <= 1 ? prev : px))
      onRows(widget.id, rowsForHeight(px, row, gap))
    }
    const resizes = new ResizeObserver(measure)
    // The table arrives after the query resolves (and is replaced by a chart or back): follow it.
    const watch = () => {
      const table = cell.querySelector("table")
      if (table) resizes.observe(table)
      measure()
    }
    resizes.observe(cell)
    const mutations = new MutationObserver(watch)
    mutations.observe(cell, { childList: true, subtree: true })
    watch()
    return () => {
      resizes.disconnect()
      mutations.disconnect()
    }
  }, [widget.id, mode, cap, onRows])
  return (
    <div ref={ref} className="a-cell" data-fit={mode} data-compact={compact(widget)} data-widget={widget.id} style={{ ...cellStyle(widget), height }}>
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
  // `fitted` carries measured heights; a table's ceiling is the height that was stored.
  const storedRows = useMemo(() => new Map(widgets.map((w) => [w.id, w.layout.h])), [widgets])
  return (
    <div className={cn("a-grid", className)} data-editing={editing ? "true" : undefined}>
      {inOrder(fitted, domOrder).map((widget, i) => {
        const content = <WidgetView widget={widget} host={host} order={i} chrome={chrome?.(widget)} />
        if (cell) return cell(widget, content)
        const mode = fitMode(widget)
        if (mode)
          return (
            <FitCell key={widget.id} widget={widget} mode={mode} cap={storedRows.get(widget.id) ?? widget.layout.h} onRows={onRows}>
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
