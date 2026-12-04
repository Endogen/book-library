"use client"

/**
 * Chart kit shared by every analytics chart: mark interaction (click, context menu, keyboard, touch) on top of the
 * generic frame in `components/codex/ChartViewport` (measured viewport, hover/focus tooltip, roving keyboard focus).
 * Charts are plain SVG/HTML driven by d3 scales.
 */
import type { KeyboardEvent, MouseEvent } from "react"

export { ChartTooltip, ChartViewport, placeTip, useElementSize, useRovingMarks, type Size, type TipContent, type TipHandle, type TipHelpers, type TipRow } from "@/components/codex/ChartViewport"

/* ---------------------------------------------------------------- interaction */

export interface MarkEvent {
  /** Result row index the mark stands for (drill-down + cross-filter key). */
  row: number
  /** `select` toggles a cross-filter; `menu` opens the mark's action menu (drill-down, explore ...). */
  kind: "select" | "menu"
  /** Viewport coordinates for the menu. */
  x: number
  y: number
  /** Add to the current selection instead of replacing it. */
  additive: boolean
}

export interface ChartInteraction {
  /** Result rows currently selected (cross-filter source). */
  selected?: ReadonlySet<number>
  onMark?: (event: MarkEvent) => void
}

const isTouch = (e: MouseEvent) => (e.nativeEvent as PointerEvent).pointerType === "touch"

function centreOf(el: Element) {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

const MENU_KEYS = new Set(["ContextMenu"])

function keyHandler(fire: (kind: MarkEvent["kind"], x: number, y: number, additive: boolean) => void) {
  return (e: KeyboardEvent) => {
    const { x, y } = centreOf(e.currentTarget)
    const activate = e.key === "Enter" || e.key === " "
    const menu = MENU_KEYS.has(e.key) || (e.key === "F10" && e.shiftKey)
    if (!activate && !menu) return
    e.preventDefault()
    fire(menu || e.shiftKey ? "menu" : "select", x, y, false)
  }
}

/** Props that make an SVG/HTML element a focusable, clickable mark. `rowIndex` -1 marks are inert (e.g. "Other"). */
export function markProps(row: number, label: string, interaction: ChartInteraction | undefined, tabbable = false) {
  const onMark = interaction?.onMark
  if (!onMark || row < -1) return {}
  const fire = (kind: MarkEvent["kind"], x: number, y: number, additive: boolean) => onMark({ row, kind, x, y, additive })
  const selected = interaction?.selected?.has(row) ?? false
  return {
    role: "button" as const,
    tabIndex: tabbable ? 0 : -1,
    "aria-label": label,
    "aria-pressed": selected,
    "data-mark": "",
    "data-selected": selected ? "true" : undefined,
    className: "a-mark",
    onClick: (e: MouseEvent) => {
      e.stopPropagation()
      const menu = isTouch(e) || e.shiftKey || e.altKey
      fire(menu ? "menu" : "select", e.clientX, e.clientY, e.ctrlKey || e.metaKey)
    },
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault()
      fire("menu", e.clientX, e.clientY, false)
    },
    onKeyDown: keyHandler(fire),
  }
}

/** Hatch pattern for "Unknown" marks; place once inside an <svg>. */
export function HatchDefs() {
  return (
    <defs>
      <pattern id="a-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="var(--card)" />
        <rect width="2.5" height="6" fill="var(--chart-axis)" opacity="0.55" />
      </pattern>
    </defs>
  )
}
