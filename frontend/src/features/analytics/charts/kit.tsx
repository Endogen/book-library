"use client"

/**
 * Chart kit shared by every chart: measured viewport, hover/focus tooltip, mark interaction (click, context menu,
 * keyboard, touch) and roving keyboard focus across marks. Charts are plain SVG/HTML driven by d3 scales.
 */
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react"
import { cn } from "@/lib/utils"

/* ------------------------------------------------------------------- size */

export interface Size {
  width: number
  height: number
}

/** Observes an element's content box. Starts at 0x0 on the server and first render. */
export function useElementSize<T extends HTMLElement>(): [RefObject<T | null>, Size] {
  const ref = useRef<T>(null)
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size]
}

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

const ARROWS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

/** Arrow keys move focus between the marks of one chart (one tab stop per chart, not one per mark). */
export function useRovingMarks() {
  return useCallback((e: KeyboardEvent<HTMLElement>) => {
    const step = ARROWS[e.key]
    if (!step && e.key !== "Home" && e.key !== "End") return
    const marks = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-mark]")]
    const at = marks.indexOf(document.activeElement as HTMLElement)
    if (at < 0) return
    e.preventDefault()
    const next = e.key === "Home" ? 0 : e.key === "End" ? marks.length - 1 : Math.min(marks.length - 1, Math.max(0, at + step))
    marks.forEach((m, i) => m.setAttribute("tabindex", i === next ? "0" : "-1"))
    marks[next]?.focus()
  }, [])
}

/* ---------------------------------------------------------------------- tooltip */

export interface TipRow {
  color?: string
  label: string
  value: string
  /** Secondary text (previous period). */
  note?: string
}
export interface TipContent {
  title: string
  rows: TipRow[]
  hint?: string
}
interface TipState {
  x: number
  y: number
  content: TipContent
}

export function useChartTip() {
  const [tip, setTip] = useState<TipState | null>(null)
  const hide = useCallback(() => setTip(null), [])
  const show = useCallback((e: { clientX: number; clientY: number; currentTarget: Element }, content: TipContent, container: HTMLElement | null) => {
    const box = container?.getBoundingClientRect()
    if (!box) return
    const fromPointer = e.clientX !== 0 || e.clientY !== 0
    const target = e.currentTarget.getBoundingClientRect()
    const x = (fromPointer ? e.clientX : target.left + target.width / 2) - box.left
    const y = (fromPointer ? e.clientY : target.top) - box.top
    setTip({ x, y, content })
  }, [])
  return { tip, show, hide }
}

/** Absolutely positioned tooltip; flips left/up near the edges of the chart. */
export function ChartTooltip({ tip, width }: { tip: TipState | null; width: number }) {
  if (!tip) return null
  const flip = tip.x > width * 0.6
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-20 max-w-[16rem] min-w-32 border border-rule-strong bg-popover px-2.5 py-2 text-xs text-popover-foreground shadow-lifted"
      style={{ left: tip.x, top: tip.y, transform: `translate(${flip ? "calc(-100% - 12px)" : "12px"}, calc(-100% - 8px))` }}
    >
      <p className="font-display text-[0.8125rem] leading-tight font-medium">{tip.content.title}</p>
      <ul className="mt-1.5 space-y-0.5">
        {tip.content.rows.map((r, i) => (
          <li key={`${r.label}-${i}`} className="flex items-baseline justify-between gap-3">
            <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
              {r.color && <span aria-hidden="true" className="size-2 shrink-0 border border-foreground/25" style={{ background: r.color }} />}
              <span className="truncate">{r.label}</span>
            </span>
            <span className="numeric font-medium whitespace-nowrap">
              {r.value}
              {r.note && <span className="ml-1.5 font-normal text-muted-foreground">{r.note}</span>}
            </span>
          </li>
        ))}
      </ul>
      {tip.content.hint && <p className="mt-1.5 border-t border-border pt-1 text-[0.6875rem] text-muted-foreground">{tip.content.hint}</p>}
    </div>
  )
}

/* ------------------------------------------------------------------- viewport */

/** What a mark needs to show its tooltip: positions are resolved against the chart box when the event fires. */
export interface TipHelpers {
  show: (e: { clientX: number; clientY: number; currentTarget: Element }, content: TipContent) => void
  hide: () => void
}

interface ViewportProps {
  /** Receives the measured size; not called until the element has a width. */
  children: (size: Size, helpers: TipHelpers) => ReactNode
  className?: string
  /** Whether a selection exists (dims unselected marks). */
  selecting?: boolean
  label?: string
}

/** Fills its parent, measures it, hosts the tooltip and the roving-focus keyboard handler. */
export function ChartViewport({ children, className, selecting, label }: ViewportProps) {
  const [ref, size] = useElementSize<HTMLDivElement>()
  const tip = useChartTip()
  const onKeyDown = useRovingMarks()
  const { show, hide } = tip
  const helpers = useMemo<TipHelpers>(() => ({ show: (e, content) => show(e, content, e.currentTarget.closest<HTMLElement>("[data-chart]")), hide }), [show, hide])
  const ready = size.width > 0 && size.height > 0
  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      data-chart=""
      data-selecting={selecting ? "true" : undefined}
      onKeyDown={onKeyDown}
      className={cn("a-chart relative h-full min-h-0 w-full", className)}
    >
      {ready && children(size, helpers)}
      {ready && <ChartTooltip tip={tip.tip} width={size.width} />}
    </div>
  )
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
