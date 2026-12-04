"use client"

import { categoryMark } from "../model/chart-data"
import { fitText } from "./axis"
import { ChartViewport, type Size } from "./kit"
import { MarkGroup, type TipHelpers } from "./mark"
import { CLICK_HINT, colorOf, tipFor, type ChartProps } from "./types"

type Inner = ChartProps & { size: Size; helpers: TipHelpers }

export function RadarChart(props: ChartProps) {
  return (
    <ChartViewport selecting={(props.interaction?.selected?.size ?? 0) > 0} label={props.label}>
      {(size, helpers) => <Web {...props} size={size} helpers={helpers} />}
    </ChartViewport>
  )
}

const RINGS = [0.25, 0.5, 0.75, 1]

const point = (cx: number, cy: number, r: number, i: number, n: number): [number, number] => {
  const a = (Math.PI * 2 * i) / n - Math.PI / 2
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]
}

/** Each category is an axis; each series a polygon. Axes are scaled together so shapes are comparable. */
function Web(props: Inner) {
  const { data, size, interaction, colors, helpers, fmt } = props
  const n = data.categories.length
  const cx = size.width / 2
  const cy = size.height / 2
  const r = Math.max(30, Math.min(size.width, size.height) / 2 - 34)
  const max = Math.max(...data.values.flat().map((v) => v ?? 0), 1e-9)
  const path = (s: number) =>
    data.values[s]
      .map((v, i) => point(cx, cy, ((v ?? 0) / max) * r, i, n))
      .map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`)
      .join("") + "Z"
  return (
    <svg width={size.width} height={size.height} role="img" aria-label={props.label} className="block">
      {RINGS.map((k) => (
        <polygon key={k} points={data.categories.map((_, i) => point(cx, cy, r * k, i, n).join(",")).join(" ")} fill="none" stroke="var(--chart-grid)" />
      ))}
      {data.categories.map((cat, i) => {
        const [ex, ey] = point(cx, cy, r, i, n)
        const [lx, ly] = point(cx, cy, r + 14, i, n)
        const anchor = Math.abs(lx - cx) < 4 ? "middle" : lx > cx ? "start" : "end"
        return (
          <g key={cat.key}>
            <line x1={cx} y1={cy} x2={ex} y2={ey} stroke="var(--chart-grid)" />
            <text x={lx} y={ly} textAnchor={anchor} dominantBaseline="central" className="fill-muted-foreground text-[11px]">
              {fitText(cat.label, 80, 11)}
            </text>
          </g>
        )
      })}
      {data.series.map((s, i) => (
        <path key={s.key} d={path(i)} fill={colorOf(data, i, colors)} fillOpacity={0.16} stroke={colorOf(data, i, colors)} strokeWidth={2} strokeLinejoin="round" className="a-fade" />
      ))}
      {data.categories.map((cat, c) => {
        const [mx, my] = point(cx, cy, r, c, n)
        return (
          <MarkGroup key={cat.key} row={categoryMark(data, c)} label={`${cat.label}: ${data.series.map((s, i) => `${s.label} ${fmt(i, data.values[i][c])}`).join(", ")}`} interaction={interaction} tabbable={c === 0} helpers={helpers} content={tipFor(props, c, interaction?.onMark ? CLICK_HINT : undefined)}>
            <circle cx={mx} cy={my} r={14} fill="transparent" />
            {data.series.map((s, i) => {
              const [x, y] = point(cx, cy, ((data.values[i][c] ?? 0) / max) * r, c, n)
              return <circle key={s.key} cx={x} cy={y} r={3.5} fill="var(--card)" stroke={colorOf(data, i, colors)} strokeWidth={2} />
            })}
          </MarkGroup>
        )
      })}
    </svg>
  )
}
