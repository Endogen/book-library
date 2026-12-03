"use client"

import { scalePoint, type ScaleLinear, type ScalePoint } from "d3-scale"
import { area as d3area, curveMonotoneX, line as d3line, stack as d3stack } from "d3-shape"
import { useId, useMemo, useState } from "react"
import { axisLabel, fitText, isIntegerData, labelEvery, linearScale, textWidth } from "./axis"
import { ChartViewport, type Size } from "./kit"
import { MarkGroup, type TipHelpers } from "./mark"
import { CLICK_HINT, colorOf, tipFor, type ChartProps } from "./types"

export interface LineAreaProps extends ChartProps {
  area?: boolean
  stacked?: boolean
}

type Inner = LineAreaProps & { size: Size; helpers: TipHelpers }
type Layer = { lo: (number | null)[]; hi: (number | null)[] }

export function LineAreaChart(props: LineAreaProps) {
  return (
    <ChartViewport selecting={(props.interaction?.selected?.size ?? 0) > 0} label={props.label}>
      {(size, helpers) => <Plot {...props} size={size} helpers={helpers} />}
    </ChartViewport>
  )
}

/** Stacked layers (area, several series) or plain value columns. */
function layers(props: LineAreaProps, stacked: boolean): Layer[] {
  const { data } = props
  const n = data.categories.length
  if (!stacked) return data.values.map((vals) => ({ lo: vals.map(() => 0), hi: vals }))
  const keys = data.series.map((_, i) => i)
  const out = d3stack<number, number>()
    .keys(keys)
    .value((c, key) => data.values[key][c] ?? 0)(Array.from({ length: n }, (_, c) => c))
  return out.map((layer) => ({ lo: layer.map((p) => p[0]), hi: layer.map((p) => p[1]) }))
}

interface Geo {
  stacked: boolean
  layer: Layer[]
  left: number
  right: number
  top: number
  innerW: number
  innerH: number
  step: number
  every: number
  endLabels: boolean
  ticks: number[]
  x: ScalePoint<number>
  y: ScaleLinear<number, number>
}

/** Series names go at the line ends when there is room (direct labelling instead of a legend). */
function endLabelSpace({ data, size }: Inner): { endLabels: boolean; right: number } {
  const endLabels = data.series.length > 1 && data.series.length <= 5 && size.width >= 460
  return { endLabels, right: endLabels ? Math.min(110, Math.max(...data.series.map((s) => textWidth(s.label, 11))) + 18) : 12 }
}

function geometry(props: Inner): Geo {
  const { data, fmt, size, area = false } = props
  const stacked = (props.stacked ?? false) && area && data.series.length > 1
  const layer = layers(props, stacked)
  const { endLabels, right } = endLabelSpace(props)
  const { scale, ticks } = linearScale([...layer.flatMap((l) => l.hi), ...(data.compare ?? []).flat()], [0, 1], { integer: isIntegerData(data) })
  const left = Math.max(...ticks.map((t) => textWidth(fmt(0, t, true), 11)), 16) + 10
  const top = 12
  const innerH = Math.max(10, size.height - top - 28)
  const innerW = Math.max(10, size.width - left - right)
  const n = data.categories.length
  const x = scalePoint<number>().domain(data.categories.map((_, i) => i)).range([left, left + innerW]).padding(n > 1 ? 0.12 : 0.5)
  const step = n > 1 ? innerW / (n - 1 + 0.24) : innerW
  const widest = Math.max(...data.categories.map((c) => textWidth(axisLabel(c, data, props.enumKeys, props.locale), 11)), 10) + 8
  return { stacked, layer, left, right, top, innerW, innerH, step, every: labelEvery(step, widest), endLabels, ticks, x, y: scale.copy().range([top + innerH, top]) }
}

type Paint = { geo: Geo; props: Inner; uid: string }

function Grid({ geo, props }: Paint) {
  return (
    <>
      {geo.ticks.map((t) => (
        <g key={t}>
          <line x1={geo.left} x2={geo.left + geo.innerW} y1={geo.y(t)} y2={geo.y(t)} stroke="var(--chart-grid)" strokeWidth={1} />
          <text x={geo.left - 6} y={geo.y(t)} textAnchor="end" dominantBaseline="central" className="fill-muted-foreground text-[11px]" style={{ fontVariantNumeric: "tabular-nums" }}>
            {props.fmt(0, t, true)}
          </text>
        </g>
      ))}
    </>
  )
}

function Gradients({ geo, props, uid }: Paint) {
  const { data, colors } = props
  return (
    <defs>
      {data.series.map((_, i) => (
        <linearGradient key={i} id={`${uid}-g${i}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={colorOf(data, i, colors)} stopOpacity={geo.stacked ? 0.75 : 0.32} />
          <stop offset="100%" stopColor={colorOf(data, i, colors)} stopOpacity={geo.stacked ? 0.55 : 0.04} />
        </linearGradient>
      ))}
    </defs>
  )
}

function Lines({ geo, props, uid }: Paint) {
  const { data, colors, area } = props
  const { x, y, layer } = geo
  const line = d3line<number | null>().defined((v) => v !== null).curve(curveMonotoneX)
  const areaGen = d3area<number>().curve(curveMonotoneX)
  const cats = data.categories.map((_, c) => c)
  return (
    <>
      {area &&
        layer.map((l, s) => (
          <path key={`a${s}`} className="a-fade" fill={`url(#${uid}-g${s})`} d={areaGen.x((c) => x(c) ?? 0).y0((c) => y(l.lo[c] ?? 0)).y1((c) => y(l.hi[c] ?? 0))(cats) ?? undefined} />
        ))}
      {(data.compare ?? []).map((vals, s) => (
        <path key={`c${s}`} d={line.x((_, c) => x(c) ?? 0).y((v) => y(v ?? 0))(vals) ?? undefined} fill="none" stroke={colorOf(data, s, colors)} strokeWidth={1.5} strokeDasharray="4 3" opacity={0.6} />
      ))}
      {layer.map((l, s) => (
        <path key={`l${s}`} pathLength={1} className="a-draw" d={line.x((_, c) => x(c) ?? 0).y((v) => y(v ?? 0))(l.hi) ?? undefined} fill="none" stroke={colorOf(data, s, colors)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      ))}
    </>
  )
}

function Dots({ geo, props, hover }: Paint & { hover: number | null }) {
  const { data, colors } = props
  const n = data.categories.length
  if (n > 40 && hover === null) return null
  return (
    <>
      {geo.layer.map((l, s) =>
        l.hi.map((v, c) =>
          v === null || (n > 40 && c !== hover) ? null : (
            <circle key={`${s}-${c}`} cx={geo.x(c)} cy={geo.y(v)} r={c === hover ? 4.5 : 2.5} fill="var(--card)" stroke={colorOf(data, s, colors)} strokeWidth={2} className="a-pop" style={{ ["--i" as string]: c }} />
          ),
        ),
      )}
    </>
  )
}

function Labels({ geo, props }: Paint) {
  const { data, colors, enumKeys, locale } = props
  return (
    <>
      {geo.endLabels &&
        data.series.map((s, i) => {
          const last = geo.layer[i].hi.at(-1)
          return last === null || last === undefined ? null : (
            <g key={s.key}>
              <rect x={geo.left + geo.innerW + 8} y={geo.y(last) - 4} width={8} height={8} fill={colorOf(data, i, colors)} />
              <text x={geo.left + geo.innerW + 20} y={geo.y(last)} dominantBaseline="central" className="fill-foreground text-[11px]">
                {fitText(s.label, geo.right - 24, 11)}
              </text>
            </g>
          )
        })}
      {data.categories.map((cat, c) =>
        c % geo.every === 0 ? (
          <text key={cat.key} x={geo.x(c)} y={geo.top + geo.innerH + 17} textAnchor="middle" className="fill-muted-foreground text-[11px]">
            {fitText(axisLabel(cat, data, enumKeys, locale), geo.step * geo.every, 11)}
          </text>
        ) : null,
      )}
    </>
  )
}

function Plot(props: Inner) {
  const { data, fmt, size, helpers, interaction } = props
  const [hover, setHover] = useState<number | null>(null)
  const uid = useId().replace(/:/g, "")
  const geo = useMemo(() => geometry(props), [props])
  const paint: Paint = { geo, props, uid }
  const { x, top, innerH, step } = geo
  return (
    <svg width={size.width} height={size.height} role="img" aria-label={props.label} className="block" onPointerLeave={() => setHover(null)}>
      <Gradients {...paint} />
      <Grid {...paint} />
      {data.categories.map((_, c) => (interaction?.selected?.has(data.rows[0]?.[c] ?? -2) ? <rect key={c} x={(x(c) ?? 0) - step / 2} y={top} width={step} height={innerH} fill="var(--chart-1)" opacity={0.1} /> : null))}
      <Lines {...paint} />
      <Dots {...paint} hover={hover} />
      {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={top} y2={top + innerH} stroke="var(--chart-axis)" strokeWidth={1} strokeDasharray="2 3" />}
      <Labels {...paint} />
      {data.categories.map((cat, c) => (
        <MarkGroup key={cat.key} row={data.rows[0]?.[c] ?? -2} label={`${cat.label}: ${data.series.map((s, i) => `${s.label} ${fmt(i, data.values[i][c])}`).join(", ")}`} interaction={interaction} tabbable={c === 0} helpers={helpers} content={tipFor(props, c, interaction?.onMark ? CLICK_HINT : undefined)}>
          <rect x={(x(c) ?? 0) - step / 2} y={top} width={step} height={innerH} fill="transparent" onPointerEnter={() => setHover(c)} onFocus={() => setHover(c)} />
        </MarkGroup>
      ))}
    </svg>
  )
}
