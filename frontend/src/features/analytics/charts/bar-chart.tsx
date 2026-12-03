"use client"

import { scaleBand } from "d3-scale"
import { useMemo } from "react"
import { axisLabel, fitText, isIntegerData, labelEvery, linearScale, textWidth } from "./axis"
import { ChartViewport, HatchDefs, type Size } from "./kit"
import { MarkGroup, type TipHelpers } from "./mark"
import { CLICK_HINT, colorOf, tipFor, type ChartProps } from "./types"

export interface BarChartProps extends ChartProps {
  orientation: "horizontal" | "vertical"
  stacked?: boolean
  /** Touching bars with edge labels (histograms). */
  histogram?: boolean
}

const MIN_ROW = 24
const MAX_ROW = 44
const UNKNOWN = "Unknown"
const style = (i: number) => ({ ["--i" as string]: i })

interface Segment {
  s: number
  c: number
  a: number
  b: number
  value: number
}

function segments(props: ChartProps, stacked: boolean): Segment[] {
  const { data } = props
  return data.categories.flatMap((_, c) => {
    let acc = 0
    return data.series.flatMap((_s, s) => {
      const value = data.values[s][c]
      if (value === null) return []
      const a = stacked ? acc : 0
      acc += stacked ? Math.max(0, value) : 0
      return [{ s, c, a, b: a + value, value }]
    })
  })
}

/** The bar length shown per category: the stack total or the tallest grouped bar. */
function shownValue(props: ChartProps, stacked: boolean, c: number): number {
  const vals = props.data.values.map((s) => s[c] ?? 0)
  return stacked ? vals.reduce((n, v) => n + v, 0) : Math.max(0, ...vals)
}

function useBarModel(props: BarChartProps) {
  const stacked = (props.stacked ?? false) && props.data.series.length > 1
  return useMemo(
    () => ({ stacked, segs: segments(props, stacked), shown: props.data.categories.map((_, c) => shownValue(props, stacked, c)) }),
    [props, stacked],
  )
}

type Inner = BarChartProps & { size: Size; helpers: TipHelpers }

export function BarChart(props: BarChartProps) {
  const horizontal = props.orientation === "horizontal"
  return (
    <ChartViewport selecting={(props.interaction?.selected?.size ?? 0) > 0} label={props.label} className={horizontal ? "overflow-x-hidden overflow-y-auto" : undefined}>
      {(size, helpers) => (horizontal ? <Horizontal {...props} size={size} helpers={helpers} /> : <Vertical {...props} size={size} helpers={helpers} />)}
    </ChartViewport>
  )
}

interface BarProps {
  inner: Inner
  seg: Segment
  tabbable: boolean
  rect: { x: number; y: number; w: number; h: number }
  hit: { x: number; y: number; w: number; h: number }
  grow: "a-grow-x" | "a-grow-y"
}

function Bar({ inner, seg, tabbable, rect, hit, grow }: BarProps) {
  const { data, fmt, interaction, colors, helpers } = inner
  const row = data.rows[seg.s][seg.c]
  const unknown = data.categories[seg.c].label === UNKNOWN
  const stacked = (inner.stacked ?? false) && data.series.length > 1
  return (
    <MarkGroup
      row={row}
      label={`${data.categories[seg.c].label}, ${data.series[seg.s].label}: ${fmt(seg.s, seg.value)}`}
      interaction={interaction}
      tabbable={tabbable}
      helpers={helpers}
      content={tipFor(inner, seg.c, interaction?.onMark ? CLICK_HINT : undefined)}
    >
      <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} fill={unknown ? "url(#a-hatch)" : colorOf(data, seg.s, colors)} stroke={unknown ? "var(--chart-axis)" : stacked ? "var(--card)" : "none"} strokeWidth={stacked || unknown ? 1 : 0} className={grow} style={style(seg.c)} />
      <rect x={hit.x} y={hit.y} width={hit.w} height={hit.h} fill="transparent" />
    </MarkGroup>
  )
}

function Horizontal(props: Inner) {
  const { data, fmt, size, showValues = true } = props
  const { stacked, segs, shown } = useBarModel(props)
  const cmp = data.compare?.[0] ?? []
  const labelPx = Math.min(size.width * 0.38, Math.max(60, ...data.categories.map((c) => textWidth(c.label, 12))) + 8)
  const valuePx = showValues ? Math.max(...shown.map((v) => textWidth(fmt(0, v, true), 11)), 20) + 10 : 8
  const n = data.categories.length
  const height = Math.max(Math.min(size.height, n * MAX_ROW + 8), n * MIN_ROW + 8)
  const innerW = Math.max(10, size.width - labelPx - valuePx)
  const y = scaleBand<number>().domain(data.categories.map((_, i) => i)).range([4, height - 4]).paddingInner(0.28).paddingOuter(0.1)
  const { scale: x } = linearScale([...shown, ...cmp], [labelPx, labelPx + innerW], { integer: isIntegerData(props.data) })
  const grouped = data.series.length > 1 && !stacked
  const sub = scaleBand<number>().domain(data.series.map((_, i) => i)).range([0, y.bandwidth()]).paddingInner(0.1)
  const barH = grouped ? sub.bandwidth() : y.bandwidth()
  return (
    <svg width={size.width} height={height} role="img" aria-label={props.label} className="block">
      <HatchDefs />
      {x.ticks(4).map((t) => (
        <line key={t} x1={x(t)} x2={x(t)} y1={4} y2={height - 4} stroke="var(--chart-grid)" strokeWidth={1} />
      ))}
      {data.categories.map((cat, c) => (
        <text key={cat.key} x={labelPx - 8} y={(y(c) ?? 0) + y.bandwidth() / 2} textAnchor="end" dominantBaseline="central" className="fill-foreground text-xs">
          {fitText(cat.label, labelPx - 8, 12)}
          <title>{cat.label}</title>
        </text>
      ))}
      {segs.map((seg) => {
        const top = (y(seg.c) ?? 0) + (grouped ? (sub(seg.s) ?? 0) : 0)
        const rect = { x: x(seg.a), y: top, w: Math.max(seg.value > 0 ? 1 : 0, x(seg.b) - x(seg.a)), h: barH }
        return <Bar key={`${seg.s}-${seg.c}`} inner={props} seg={seg} tabbable={seg.s === 0 && seg.c === 0} rect={rect} hit={{ x: labelPx, y: top - 2, w: innerW, h: barH + 4 }} grow="a-grow-x" />
      })}
      {cmp.map((prev, c) =>
        prev === null ? null : <line key={c} x1={x(prev)} x2={x(prev)} y1={(y(c) ?? 0) - 2} y2={(y(c) ?? 0) + y.bandwidth() + 2} stroke="var(--foreground)" strokeWidth={2} strokeDasharray="3 2" opacity={0.7} />,
      )}
      {showValues &&
        shown.map((v, c) => (
          <text key={c} x={x(v) + 6} y={(y(c) ?? 0) + y.bandwidth() / 2} dominantBaseline="central" className="a-fade fill-foreground text-[11px] font-medium" style={{ fontVariantNumeric: "tabular-nums", ...style(c) }}>
            {fmt(0, v, true)}
          </text>
        ))}
    </svg>
  )
}

function Vertical(props: Inner) {
  const { data, fmt, size, histogram = false, showValues } = props
  const { stacked, segs, shown } = useBarModel(props)
  const cmp = data.compare?.[0] ?? []
  const { scale: y0, ticks } = linearScale([...shown, ...cmp], [0, 1], { integer: isIntegerData(props.data) })
  const left = Math.max(...ticks.map((t) => textWidth(fmt(0, t, true), 11)), 16) + 10
  const top = 14
  const bottom = 26
  const innerH = Math.max(10, size.height - top - bottom)
  const innerW = Math.max(10, size.width - left - 8)
  const y = y0.copy().range([top + innerH, top])
  const x = scaleBand<number>().domain(data.categories.map((_, i) => i)).range([left, left + innerW]).paddingInner(histogram ? 0.04 : 0.24).paddingOuter(histogram ? 0 : 0.1)
  const grouped = data.series.length > 1 && !stacked
  const sub = scaleBand<number>().domain(data.series.map((_, i) => i)).range([0, x.bandwidth()]).paddingInner(0.08)
  const barW = grouped ? sub.bandwidth() : x.bandwidth()
  const every = labelEvery(x.step(), Math.max(...data.categories.map((c) => textWidth(axisLabel(c, data, props.enumKeys, props.locale), 11)), 10) + 6)
  return (
    <svg width={size.width} height={size.height} role="img" aria-label={props.label} className="block">
      <HatchDefs />
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={left + innerW} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} />
          <text x={left - 6} y={y(t)} textAnchor="end" dominantBaseline="central" className="fill-muted-foreground text-[11px]" style={{ fontVariantNumeric: "tabular-nums" }}>
            {fmt(0, t, true)}
          </text>
        </g>
      ))}
      {segs.map((seg) => {
        const bx = (x(seg.c) ?? 0) + (grouped ? (sub(seg.s) ?? 0) : 0)
        const rect = { x: bx, y: y(seg.b), w: barW, h: Math.max(0, y(seg.a) - y(seg.b)) }
        return <Bar key={`${seg.s}-${seg.c}`} inner={props} seg={seg} tabbable={seg.s === 0 && seg.c === 0} rect={rect} hit={{ x: x(seg.c) ?? 0, y: top, w: x.bandwidth(), h: innerH }} grow="a-grow-y" />
      })}
      <line x1={left} x2={left + innerW} y1={y(0)} y2={y(0)} stroke="var(--chart-axis)" strokeWidth={1} />
      {cmp.map((prev, c) =>
        prev === null ? null : <line key={c} x1={x(c)} x2={(x(c) ?? 0) + x.bandwidth()} y1={y(prev)} y2={y(prev)} stroke="var(--foreground)" strokeWidth={2} strokeDasharray="3 2" opacity={0.7} />,
      )}
      {showValues &&
        x.bandwidth() > 22 &&
        shown.map((v, c) => (
          <text key={c} x={(x(c) ?? 0) + x.bandwidth() / 2} y={y(v) - 4} textAnchor="middle" className="a-fade fill-foreground text-[11px] font-medium" style={{ fontVariantNumeric: "tabular-nums", ...style(c) }}>
            {fmt(0, v, true)}
          </text>
        ))}
      {data.categories.map((cat, c) =>
        c % every === 0 ? (
          <text key={cat.key} x={(x(c) ?? 0) + x.bandwidth() / 2} y={top + innerH + 16} textAnchor="middle" className="fill-muted-foreground text-[11px]">
            {fitText(axisLabel(cat, data, props.enumKeys, props.locale), x.step() * every, 11)}
            <title>{cat.label}</title>
          </text>
        ) : null,
      )}
    </svg>
  )
}
