"use client"

import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { formatCurrency } from "@/lib/format"
import type { SeriesPoint } from "../../lib/price"

const HEIGHT = 220

interface Props {
  points: readonly SeriesPoint[]
  currency: string | null
  /** What the owner paid, drawn as a dashed line to read gain or loss at a glance. */
  paid: number | null
}

const dateLabel = (t: number) => new Date(t).toLocaleDateString("en", { month: "short", day: "numeric" })

function TooltipBody({ active, payload, currency }: { active?: boolean; payload?: { payload: SeriesPoint }[]; currency: string | null }) {
  const point = payload?.[0]?.payload
  if (!active || !point) return null
  return (
    <div className="border border-border bg-popover px-2.5 py-1.5 text-xs shadow-float">
      <p className="numeric font-semibold">{formatCurrency(point.price, currency)}</p>
      <p className="text-muted-foreground">{new Date(point.t).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}</p>
    </div>
  )
}

/** Price history as an area chart in the collection's palette. Loaded lazily by the market section. */
export default function MarketChart({ points, currency, paid }: Props) {
  const data = [...points]
  const prices = data.map((p) => p.price).concat(paid === null ? [] : [paid])
  const lo = Math.min(...prices)
  const hi = Math.max(...prices)
  const pad = Math.max((hi - lo) * 0.25, hi * 0.02, 0.5)
  return (
    <div role="img" aria-label={`Price history, ${points.length} quotes, from ${formatCurrency(points[0]?.price ?? null, currency)} to ${formatCurrency(points.at(-1)?.price ?? null, currency)}`} style={{ height: HEIGHT }}>
      <ResponsiveContainer width="100%" height={HEIGHT} minWidth={0}>
        <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="market-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.32} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="2 4" />
          <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={dateLabel} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} tickLine={false} axisLine={{ stroke: "var(--chart-grid)" }} minTickGap={36} />
          <YAxis domain={[Math.max(0, lo - pad), hi + pad]} width={52} tickFormatter={(v: number) => formatCurrency(v, currency).replace(/\.00$/, "")} tick={{ fill: "var(--chart-axis)", fontSize: 11 }} tickLine={false} axisLine={false} tickCount={4} />
          <Tooltip content={<TooltipBody currency={currency} />} cursor={{ stroke: "var(--chart-axis)", strokeDasharray: "3 3" }} />
          {paid !== null && <ReferenceLine y={paid} stroke="var(--oxblood)" strokeDasharray="5 4" label={{ value: "Paid", position: "insideTopLeft", fill: "var(--oxblood)", fontSize: 11 }} />}
          <Area type="monotone" dataKey="price" stroke="var(--chart-1)" strokeWidth={2} fill="url(#market-fill)" dot={{ r: 3, fill: "var(--paper-raised)", stroke: "var(--chart-1)", strokeWidth: 1.5 }} activeDot={{ r: 5 }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
