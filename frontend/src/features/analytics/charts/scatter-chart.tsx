"use client"

import { scaleSqrt } from "d3-scale"
import { categorical } from "@/lib/chart-tokens"
import type { ScatterPoint } from "../model/chart-data"
import { fitText, linearScale, textWidth } from "./axis"
import { ChartViewport, type ChartInteraction, type Size } from "./kit"
import { MarkGroup, type TipHelpers } from "./mark"
import { CLICK_HINT } from "./types"

export interface ScatterProps {
  points: ScatterPoint[]
  x: { label: string; fmt: (v: number | null, compact?: boolean) => string }
  y: { label: string; fmt: (v: number | null, compact?: boolean) => string }
  size?: { label: string; fmt: (v: number | null, compact?: boolean) => string }
  interaction?: ChartInteraction
  label: string
}

type Inner = ScatterProps & { size2: Size; helpers: TipHelpers }

export function ScatterChart(props: ScatterProps) {
  return (
    <ChartViewport selecting={(props.interaction?.selected?.size ?? 0) > 0} label={props.label}>
      {(size, helpers) => <Plot {...props} size2={size} helpers={helpers} />}
    </ChartViewport>
  )
}

interface Placed {
  p: ScatterPoint
  cx: number
  cy: number
  r: number
}

type Side = "right" | "left"

/** Labels the biggest points first and skips any label that would overlap one already placed; near the right edge it flips left. */
function labelled(placed: Placed[], maxLabels: number, width: number): Map<number, Side> {
  const taken: { x0: number; x1: number; y0: number; y1: number }[] = []
  const shown = new Map<number, Side>()
  for (const q of [...placed].sort((a, b) => b.r - a.r)) {
    const w = textWidth(fitText(q.p.label, 90, 10), 10)
    const side: Side = q.cx + q.r + 3 + w <= width - 4 ? "right" : "left"
    const x0 = side === "right" ? q.cx + q.r + 3 : q.cx - q.r - 3 - w
    const box = { x0, x1: x0 + w, y0: q.cy - 6, y1: q.cy + 6 }
    const clash = taken.some((t) => box.x0 < t.x1 && box.x1 > t.x0 && box.y0 < t.y1 && box.y1 > t.y0)
    if (!clash && shown.size < maxLabels) {
      shown.set(q.p.row, side)
      taken.push(box)
    }
  }
  return shown
}

function Plot(props: Inner) {
  const { points, x: xs, y: ys, size2: size, interaction, helpers } = props
  const bottom = 40
  const top = 10
  const xTicks = linearScale(points.map((p) => p.x), [0, 1], { includeZero: false })
  const yTicks = linearScale(points.map((p) => p.y), [0, 1], { includeZero: false })
  const left = Math.max(...yTicks.ticks.map((t) => textWidth(ys.fmt(t, true), 11)), 16) + 28
  const innerW = Math.max(10, size.width - left - 14)
  const innerH = Math.max(10, size.height - top - bottom)
  const x = xTicks.scale.copy().range([left, left + innerW])
  const y = yTicks.scale.copy().range([top + innerH, top])
  const sizes = points.flatMap((p) => (p.size === null ? [] : [p.size]))
  const radius = scaleSqrt().domain([0, Math.max(...sizes, 1)]).range([4, Math.min(22, innerW / 14)])
  const placed: Placed[] = points.map((p) => ({ p, cx: x(p.x), cy: y(p.y), r: p.size === null ? 6 : radius(p.size) }))
  const names = labelled(placed, size.width < 520 ? 6 : 14, size.width)
  return (
    <svg width={size.width} height={size.height} role="img" aria-label={props.label} className="block">
      {yTicks.ticks.map((t) => (
        <g key={`y${t}`}>
          <line x1={left} x2={left + innerW} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" />
          <text x={left - 6} y={y(t)} textAnchor="end" dominantBaseline="central" className="fill-muted-foreground text-[11px]" style={{ fontVariantNumeric: "tabular-nums" }}>
            {ys.fmt(t, true)}
          </text>
        </g>
      ))}
      {xTicks.ticks.map((t) => (
        <g key={`x${t}`}>
          <line x1={x(t)} x2={x(t)} y1={top} y2={top + innerH} stroke="var(--chart-grid)" />
          <text x={x(t)} y={top + innerH + 14} textAnchor="middle" className="fill-muted-foreground text-[11px]" style={{ fontVariantNumeric: "tabular-nums" }}>
            {xs.fmt(t, true)}
          </text>
        </g>
      ))}
      <text x={left + innerW / 2} y={size.height - 4} textAnchor="middle" className="fill-foreground text-[11px] font-medium">
        {xs.label}
      </text>
      <text transform={`translate(11 ${top + innerH / 2}) rotate(-90)`} textAnchor="middle" className="fill-foreground text-[11px] font-medium">
        {ys.label}
      </text>
      {placed.map(({ p, cx, cy, r }, i) => (
        <MarkGroup
          key={p.row}
          row={p.row}
          label={`${p.label}: ${xs.label} ${xs.fmt(p.x)}, ${ys.label} ${ys.fmt(p.y)}`}
          interaction={interaction}
          tabbable={i === 0}
          helpers={helpers}
          content={{
            title: p.label,
            rows: [
              { label: xs.label, value: xs.fmt(p.x) },
              { label: ys.label, value: ys.fmt(p.y) },
              ...(props.size && p.size !== null ? [{ label: props.size.label, value: props.size.fmt(p.size) }] : []),
            ],
            hint: interaction?.onMark ? CLICK_HINT : undefined,
          }}
        >
          <circle cx={cx} cy={cy} r={r} fill={categorical(0)} fillOpacity={0.55} stroke={categorical(0)} strokeWidth={1.5} className="a-pop" style={{ ["--i" as string]: i }} />
          {names.has(p.row) && (
            <text x={names.get(p.row) === "left" ? cx - r - 3 : cx + r + 3} y={cy} textAnchor={names.get(p.row) === "left" ? "end" : "start"} dominantBaseline="central" className="a-halo fill-foreground text-[10px]" pointerEvents="none">
              {fitText(p.label, 90, 10)}
            </text>
          )}
        </MarkGroup>
      ))}
    </svg>
  )
}
