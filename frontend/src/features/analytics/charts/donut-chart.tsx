"use client"

import { arc as d3arc, pie as d3pie, type PieArcDatum } from "d3-shape"
import { useState } from "react"
import { cn } from "@/lib/utils"
import { formatShare } from "../model/format"
import { markProps, useElementSize, type ChartInteraction, type MarkEvent } from "./kit"
import { CLICK_HINT, categoryColor, type ChartProps } from "./types"

export interface DonutProps extends ChartProps {
  /** Hollow centre (donut) or solid (pie). */
  donut: boolean
  /** Centre text: the distinct total (not the sum of slices, which can exceed it for multi-value dimensions). */
  center?: { value: string; caption: string }
}

type Slice = PieArcDatum<number>

const pointerKind = (e: React.MouseEvent): MarkEvent["kind"] => ((e.nativeEvent as PointerEvent).pointerType === "touch" || e.shiftKey ? "menu" : "select")

interface SliceProps {
  d: string | undefined
  fill: string
  index: number
  row: number
  dim: boolean
  selected: boolean
  interaction?: ChartInteraction
  setActive: (i: number | null) => void
}

function SlicePath({ d, fill, index, row, dim, selected, interaction, setActive }: SliceProps) {
  const onMark = interaction?.onMark
  return (
    <path
      d={d}
      fill={fill}
      stroke="var(--card)"
      strokeWidth={1.5}
      className="a-pop"
      data-selected={selected ? "true" : undefined}
      style={{ ["--i" as string]: index, opacity: dim ? 0.38 : 1, cursor: onMark && row >= -1 ? "pointer" : "default" }}
      aria-hidden="true"
      onPointerEnter={() => setActive(index)}
      onPointerLeave={() => setActive(null)}
      onClick={(e) => onMark?.({ row, kind: pointerKind(e), x: e.clientX, y: e.clientY, additive: e.ctrlKey || e.metaKey })}
      onContextMenu={(e) => {
        e.preventDefault()
        onMark?.({ row, kind: "menu", x: e.clientX, y: e.clientY, additive: false })
      }}
    />
  )
}

interface RingProps extends DonutProps {
  diameter: number
  active: number | null
  setActive: (i: number | null) => void
}

function Ring(props: RingProps) {
  const { data, fmt, interaction, colors, donut, center, diameter, active, setActive } = props
  const values = data.values[0] ?? []
  const r = diameter / 2
  const slices = d3pie<number>().sort(null).padAngle(0.012).value((v) => Math.max(0, v))(values.map((v) => v ?? 0))
  const inner = donut ? r * 0.62 : 0
  const arcGen = d3arc<Slice>().innerRadius(inner).outerRadius(r - 2)
  const hoverArc = d3arc<Slice>().innerRadius(inner).outerRadius(r + 1)
  const selecting = (interaction?.selected?.size ?? 0) > 0
  return (
    <svg width={diameter} height={diameter} viewBox={`${-r} ${-r} ${diameter} ${diameter}`} role="img" aria-label={props.label} className="shrink-0">
      {slices.map((s, i) => {
        const row = data.rows[0][i]
        const sel = interaction?.selected?.has(row) ?? false
        return (
          <SlicePath
            key={data.categories[i].key}
            d={(active === i ? hoverArc : arcGen)(s) ?? undefined}
            fill={categoryColor(data.categories[i].label, i, colors)}
            index={i}
            row={row}
            dim={selecting && !sel}
            selected={sel}
            interaction={interaction}
            setActive={setActive}
          />
        )
      })}
      {center && donut && (
        <g textAnchor="middle" pointerEvents="none">
          <text y={-2} className="fill-foreground font-display text-2xl font-medium" style={{ fontVariantNumeric: "tabular-nums" }}>
            {active !== null ? fmt(0, values[active], true) : center.value}
          </text>
          <text y={18} className="fill-muted-foreground text-[11px]">
            {active !== null ? data.categories[active].label : center.caption}
          </text>
        </g>
      )}
    </svg>
  )
}

const shareText = (share: number, v: number, locale?: string) => (share < 0.1 && v > 0 ? `<${formatShare(0.1, locale)}` : formatShare(share, locale, share >= 10 ? 0 : 1))

function Legend({ data, fmt, interaction, colors, active, setActive, locale }: ChartProps & { active: number | null; setActive: (i: number | null) => void }) {
  const values = data.values[0] ?? []
  const total = values.reduce<number>((n, v) => n + (v ?? 0), 0)
  return (
    <ul className="min-w-0 flex-1 space-y-0.5 self-stretch overflow-y-auto py-1 text-sm" aria-label="Slices">
      {data.categories.map((cat, i) => {
        const v = values[i] ?? 0
        const share = total > 0 ? (v / total) * 100 : 0
        const label = `${cat.label}: ${fmt(0, values[i])}, ${formatShare(share, locale)} of shown`
        const { className: markClass, role: _role, ...rest } = markProps(data.rows[0][i], label, interaction, i === 0) as Record<string, unknown>
        return (
          <li key={cat.key}>
            <button
              type="button"
              {...rest}
              className={cn("group flex min-h-8 w-full items-center gap-2 px-1.5 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11", active === i && "bg-muted", String(markClass ?? ""))}
              onPointerEnter={() => setActive(i)}
              onPointerLeave={() => setActive(null)}
              title={interaction?.onMark ? CLICK_HINT : undefined}
            >
              <span aria-hidden="true" className="size-2.5 shrink-0 border border-foreground/25" style={{ background: categoryColor(cat.label, i, colors) }} />
              <span className="min-w-0 flex-1 truncate">{cat.label}</span>
              <span className="numeric text-xs text-muted-foreground">{shareText(share, v, locale)}</span>
              <span className="numeric w-14 text-right font-medium">{fmt(0, values[i], true)}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Share-of-whole chart. The legend list doubles as the keyboard-accessible mark set. */
export function DonutChart(props: DonutProps) {
  const [ref, size] = useElementSize<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const wide = size.width >= 380
  const diameter = Math.max(80, Math.min(wide ? size.width * 0.46 : size.width, wide ? size.height : size.height * 0.5, 280))
  const selecting = (props.interaction?.selected?.size ?? 0) > 0
  return (
    <div ref={ref} role="group" aria-label={props.label} data-selecting={selecting ? "true" : undefined} className={cn("a-chart flex h-full min-h-0 w-full gap-4", wide ? "items-center" : "flex-col items-center justify-center")}>
      {size.width > 0 && (
        <>
          <Ring {...props} diameter={diameter} active={active} setActive={setActive} />
          <Legend {...props} active={active} setActive={setActive} />
        </>
      )}
    </div>
  )
}
