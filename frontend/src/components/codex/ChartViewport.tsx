"use client"

/**
 * The frame every hand-built SVG chart draws into: a measured viewport, the hover/focus tooltip and roving keyboard
 * focus across marks. Shared by the analytics chart kit and the book page's price history.
 */
import { createPortal } from "react-dom"
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react"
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
    // `clientWidth/Height` round to whole pixels (half up). In an auto-height card of 385.5px that makes the chart 386px tall, the card
    // grows to fit, rounds up again and so on, forever (seen in WebKit on tablet widths). Never measure more than the real box, and keep
    // `clientWidth/Height` as the cap so a scrollbar's width is still excluded.
    const measure = () => {
      const box = el.getBoundingClientRect()
      const width = Math.min(el.clientWidth, Math.floor(box.width))
      const height = Math.min(el.clientHeight, Math.floor(box.height))
      setSize((s) => (s.width === width && s.height === height ? s : { width, height }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size]
}

/* ----------------------------------------------------------------- keyboard */

const ARROWS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

/** Arrow keys move focus between the marks (`[data-mark]`) of one chart (one tab stop per chart, not one per mark). */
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
  /** Viewport (client) coordinates of the pointer, or of the focused mark. */
  x: number
  y: number
  content: TipContent
}

/** What the viewport can ask of its tooltip. The tooltip owns its state, so moving the pointer re-renders it alone, never the chart. */
export interface TipHandle {
  show: (x: number, y: number, content: TipContent) => void
  hide: () => void
}

const TIP_GAP = 12
const TIP_EDGE = 6

/** Where a tooltip of `w` x `h` goes for a pointer at (x, y): right of and above it, flipped to stay on screen. */
export function placeTip(x: number, y: number, w: number, h: number, vw: number, vh: number): { left: number; top: number } {
  let left = x + TIP_GAP
  if (left + w > vw - TIP_EDGE) left = x - TIP_GAP - w
  let top = y - TIP_GAP - h
  if (top < TIP_EDGE) top = y + TIP_GAP + 6
  return { left: Math.max(TIP_EDGE, Math.min(left, vw - w - TIP_EDGE)), top: Math.max(TIP_EDGE, Math.min(top, vh - h - TIP_EDGE)) }
}

/**
 * The chart tooltip. It lives in a portal on <body> with `position: fixed` and is moved by `transform` only, and it
 * ignores the pointer. So it can never add to the scrollable overflow of the chart or any ancestor (a scrollbar
 * appearing under the pointer narrowed the chart, moved the bar away and made the tooltip flicker), it takes no
 * part in layout (moving it is not a layout shift) and it can never steal the hover from the mark beneath it.
 */
export function ChartTooltip({ handle }: { handle: RefObject<TipHandle | null> }) {
  const [tip, setTip] = useState<TipState | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useImperativeHandle(handle, () => ({ show: (x, y, content) => setTip({ x, y, content }), hide: () => setTip(null) }), [])
  useLayoutEffect(() => {
    const el = ref.current
    if (!tip || !el) return
    const { left, top } = placeTip(tip.x, tip.y, el.offsetWidth, el.offsetHeight, document.documentElement.clientWidth, document.documentElement.clientHeight)
    el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`
  }, [tip])
  const shown = tip !== null
  useEffect(() => {
    if (!shown) return
    // The tooltip is fixed to the viewport: once the page scrolls under it, it would point at the wrong mark.
    const hide = () => setTip(null)
    window.addEventListener("scroll", hide, { capture: true, passive: true })
    return () => window.removeEventListener("scroll", hide, { capture: true })
  }, [shown])
  if (!tip || typeof document === "undefined") return null
  return createPortal(
    <div
      // A new element per distinct content: text changing width inside a mounted tooltip would count as layout shift.
      key={`${tip.content.title}|${tip.content.rows.map((r) => `${r.label}=${r.value}${r.note ?? ""}`).join(";")}|${tip.content.hint ?? ""}`}
      ref={ref}
      role="tooltip"
      className="pointer-events-none fixed top-0 left-0 z-[80] w-max max-w-[min(18rem,calc(100vw-12px))] min-w-32 border border-rule-strong bg-popover px-2.5 py-2 text-xs text-popover-foreground shadow-lifted will-change-transform"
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
    </div>,
    document.body,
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
  // A plain holder rather than useRef: the tooltip registers itself in it, and helpers only read it from event handlers.
  const [tip] = useState<{ current: TipHandle | null }>(() => ({ current: null }))
  const onKeyDown = useRovingMarks()
  const helpers = useMemo<TipHelpers>(
    () => ({
      show: (e, content) => {
        // A pointer reports where it is; a focused mark (keyboard) has no pointer, so the tooltip sits above the mark itself.
        const fromPointer = e.clientX !== 0 || e.clientY !== 0
        const target = e.currentTarget.getBoundingClientRect()
        tip.current?.show(fromPointer ? e.clientX : target.left + target.width / 2, fromPointer ? e.clientY : target.top, content)
      },
      hide: () => tip.current?.hide(),
    }),
    [tip],
  )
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
      <ChartTooltip handle={tip} />
    </div>
  )
}
