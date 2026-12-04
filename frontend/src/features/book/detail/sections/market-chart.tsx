"use client"

import { scaleLinear, scaleTime, type ScaleLinear, type ScaleTime } from "d3-scale"
import { area as d3area, curveMonotoneX, line as d3line } from "d3-shape"
import { useId, useMemo, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from "react"
import { ValueGrid } from "@/components/codex/ChartAxes"
import { ChartViewport, type Size, type TipContent, type TipHelpers } from "@/components/codex/ChartViewport"
import { textWidth } from "@/lib/chart-text"
import { formatCurrency } from "@/lib/format"
import type { SeriesPoint } from "../../lib/price"

const HEIGHT = 220
const TOP = 8
const RIGHT = 12
/** Band under the plot for the date labels. */
const AXIS = 30
/** Least room between two date labels. */
const LABEL_GAP = 36

interface Props {
  points: readonly SeriesPoint[]
  currency: string | null
  /** What the owner paid, drawn as a dashed line to read gain or loss at a glance. */
  paid: number | null
}

const dateLabel = (t: number) => new Date(t).toLocaleDateString("en", { month: "short", day: "numeric" })
const stamp = (t: number) => new Date(t).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })
/** Axis money: whole amounts without the ".00". */
const axisMoney = (v: number, currency: string | null) => formatCurrency(v, currency).replace(/\.00$/, "")

interface DateTick {
  t: number
  x: number
  label: string
}

interface Geo {
  x: ScaleTime<number, number>
  y: ScaleLinear<number, number>
  ticks: number[]
  dates: DateTick[]
  left: number
  innerW: number
  bottom: number
}

/** Prices and what was paid, padded so the line never touches the frame, on a nice scale. */
function valueScale(points: readonly SeriesPoint[], paid: number | null) {
  const prices = points.map((p) => p.price).concat(paid === null ? [] : [paid])
  const lo = Math.min(...prices)
  const hi = Math.max(...prices)
  const pad = Math.max((hi - lo) * 0.25, hi * 0.02, 0.5)
  const scale = scaleLinear().domain([Math.max(0, lo - pad), hi + pad]).nice(4)
  return { scale, ticks: scale.ticks(4) }
}

/** Date labels at the quotes themselves, thinned from the newest back so none collide (and a date shows once). */
function dateTicks(points: readonly SeriesPoint[], x: (t: number) => number, width: number): DateTick[] {
  const out: DateTick[] = []
  let edge = Infinity
  for (let i = points.length - 1; i >= 0; i--) {
    const label = dateLabel(points[i].t)
    const half = textWidth(label) / 2
    const at = Math.min(Math.max(x(points[i].t), half), width - half)
    if (at + half + LABEL_GAP > edge || label === out[0]?.label) continue
    out.unshift({ t: points[i].t, x: at, label })
    edge = at - half
  }
  return out
}

function geometry(points: readonly SeriesPoint[], currency: string | null, paid: number | null, size: Size): Geo {
  const { scale, ticks } = valueScale(points, paid)
  const left = Math.max(...ticks.map((t) => textWidth(axisMoney(t, currency))), 16) + 10
  const innerW = Math.max(10, size.width - left - RIGHT)
  const bottom = TOP + Math.max(10, size.height - TOP - AXIS)
  const x = scaleTime<number, number>()
    .domain([points[0].t, points[points.length - 1].t])
    .range([left, left + innerW])
  return { x, y: scale.copy().range([bottom, TOP]), ticks, dates: dateTicks(points, (t) => x(t), size.width), left, innerW, bottom }
}

/** Index of the quote closest in time to the plot column `px`. */
function nearest(points: readonly SeriesPoint[], x: Geo["x"], px: number): number {
  const t = x.invert(px).getTime()
  let best = 0
  for (let i = 1; i < points.length; i++) if (Math.abs(points[i].t - t) < Math.abs(points[best].t - t)) best = i
  return best
}

const STEP: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }

function keyTarget(key: string, current: number, last: number): number | null {
  if (key === "Home") return 0
  if (key === "End") return last
  return STEP[key] ? Math.min(last, Math.max(0, current + STEP[key])) : null
}

/** The highlighted quote, driven by the pointer (nearest in time) or the arrow keys, and its tooltip. */
function useQuoteCursor(points: readonly SeriesPoint[], currency: string | null, geo: Geo, helpers: TipHelpers) {
  const [active, setActive] = useState<number | null>(null)
  const tip = (i: number): TipContent => ({ title: stamp(points[i].t), rows: [{ color: "var(--chart-1)", label: "Price", value: formatCurrency(points[i].price, currency) }] })
  const showAt = (i: number, target: SVGElement) => {
    // Keyboard: the tooltip points at the quote itself.
    const box = (target.ownerSVGElement ?? target).getBoundingClientRect()
    setActive(i)
    helpers.show({ clientX: box.left + geo.x(points[i].t), clientY: box.top + geo.y(points[i].price), currentTarget: target }, tip(i))
  }
  const clear = () => {
    setActive(null)
    helpers.hide()
  }
  return {
    active,
    onPointer: (e: PointerEvent<SVGRectElement>) => {
      const box = (e.currentTarget.ownerSVGElement ?? e.currentTarget).getBoundingClientRect()
      const i = nearest(points, geo.x, e.clientX - box.left)
      setActive(i)
      helpers.show(e, tip(i))
    },
    // A finger lifting off counts as leaving: keep the quote it tapped on screen until the page scrolls.
    onPointerLeave: (e: PointerEvent) => (e.pointerType === "touch" ? undefined : clear()),
    onFocus: (e: FocusEvent<SVGRectElement>) => showAt(active ?? points.length - 1, e.currentTarget),
    onBlur: clear,
    onKeyDown: (e: KeyboardEvent<SVGRectElement>) => {
      const next = keyTarget(e.key, active ?? points.length - 1, points.length - 1)
      if (next === null) return
      e.preventDefault()
      showAt(next, e.currentTarget)
    },
  }
}

function Paths({ points, geo, uid }: { points: readonly SeriesPoint[]; geo: Geo; uid: string }) {
  const px = (p: SeriesPoint) => geo.x(p.t)
  const area = d3area<SeriesPoint>().curve(curveMonotoneX).x(px).y0(geo.bottom).y1((p) => geo.y(p.price))
  const line = d3line<SeriesPoint>().curve(curveMonotoneX).x(px).y((p) => geo.y(p.price))
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-fill`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.32} />
          <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
        </linearGradient>
      </defs>
      <path d={area(points) ?? undefined} fill={`url(#${uid}-fill)`} />
      <path d={line(points) ?? undefined} fill="none" stroke="var(--chart-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    </>
  )
}

function Frame({ geo, currency, paid }: { geo: Geo; currency: string | null; paid: number | null }) {
  const { left, innerW, bottom } = geo
  return (
    <>
      <ValueGrid ticks={geo.ticks} y={geo.y} left={left} width={innerW} format={(v) => axisMoney(v, currency)} dash="2 4" />
      <line x1={left} x2={left + innerW} y1={bottom} y2={bottom} stroke="var(--chart-grid)" strokeWidth={1} />
      {geo.dates.map((d) => (
        <text key={d.t} x={d.x} y={bottom + 17} textAnchor="middle" className="fill-muted-foreground text-[11px]">
          {d.label}
        </text>
      ))}
      {paid !== null && (
        <g data-paid="">
          <line x1={left} x2={left + innerW} y1={geo.y(paid)} y2={geo.y(paid)} stroke="var(--oxblood)" strokeWidth={1} strokeDasharray="5 4" />
          <text x={left + 5} y={geo.y(paid) + 5} dominantBaseline="hanging" fill="var(--oxblood)" className="text-[11px]">
            Paid
          </text>
        </g>
      )}
    </>
  )
}

function Dots({ points, geo, active }: { points: readonly SeriesPoint[]; geo: Geo; active: number | null }) {
  return (
    <>
      {points.map((p, i) => (
        <circle key={i} cx={geo.x(p.t)} cy={geo.y(p.price)} r={3} fill="var(--paper-raised)" stroke="var(--chart-1)" strokeWidth={1.5} />
      ))}
      {active !== null && (
        <>
          <line x1={geo.x(points[active].t)} x2={geo.x(points[active].t)} y1={TOP} y2={geo.bottom} stroke="var(--chart-axis)" strokeWidth={1} strokeDasharray="3 3" />
          <circle data-active="" cx={geo.x(points[active].t)} cy={geo.y(points[active].price)} r={5} fill="var(--chart-1)" stroke="var(--card)" strokeWidth={2} />
        </>
      )}
    </>
  )
}

function Plot({ points, currency, paid, size, helpers, label }: Props & { size: Size; helpers: TipHelpers; label: string }) {
  const uid = useId().replace(/[^\w-]/g, "")
  const geo = useMemo(() => geometry(points, currency, paid, size), [points, currency, paid, size])
  const cursor = useQuoteCursor(points, currency, geo, helpers)
  const shown = cursor.active ?? points.length - 1
  return (
    <svg width={size.width} height={size.height} role="group" aria-label={label} className="block">
      <g aria-hidden="true">
        <Frame geo={geo} currency={currency} paid={paid} />
        <Paths points={points} geo={geo} uid={uid} />
        <Dots points={points} geo={geo} active={cursor.active} />
      </g>
      <rect
        role="slider"
        tabIndex={0}
        aria-label="Quote"
        aria-valuemin={1}
        aria-valuemax={points.length}
        aria-valuenow={shown + 1}
        aria-valuetext={`${stamp(points[shown].t)}: ${formatCurrency(points[shown].price, currency)}`}
        x={geo.left}
        y={TOP}
        width={geo.innerW}
        height={geo.bottom - TOP}
        fill="transparent"
        strokeWidth={1.5}
        className="outline-none focus-visible:stroke-ring"
        onPointerDown={cursor.onPointer}
        onPointerMove={cursor.onPointer}
        onPointerLeave={cursor.onPointerLeave}
        onFocus={cursor.onFocus}
        onBlur={cursor.onBlur}
        onKeyDown={cursor.onKeyDown}
      />
    </svg>
  )
}

/**
 * Price history as an area chart in the collection's palette: SVG drawn with d3 scales inside the shared chart viewport
 * (measured size, the app's chart tooltip). Hover or arrow keys pick a quote; the card's "View as table" lists them all.
 * Loaded lazily by the market section.
 */
export default function MarketChart({ points, currency, paid }: Props) {
  if (points.length === 0) return null
  const label = `Price history, ${points.length} quotes, from ${formatCurrency(points[0].price, currency)} to ${formatCurrency(points[points.length - 1].price, currency)}`
  return (
    <div style={{ height: HEIGHT }}>
      <ChartViewport>{(size, helpers) => <Plot points={points} currency={currency} paid={paid} size={size} helpers={helpers} label={label} />}</ChartViewport>
    </div>
  )
}
