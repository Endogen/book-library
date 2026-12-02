"use client"

import { useId } from "react"

interface SparklineProps {
  values: (number | null)[]
  /** Last value is emphasised (the "now" of the KPI). */
  className?: string
  width?: number
  height?: number
  label?: string
}

/** Tiny trend line with an area wash and a dot on the latest value. Decorative unless `label` is given. */
export function Sparkline({ values, className, width = 96, height = 28, label }: SparklineProps) {
  const uid = useId().replace(/:/g, "")
  const nums = values.filter((v): v is number => v !== null)
  if (nums.length < 2) return null
  const lo = Math.min(...nums)
  const hi = Math.max(...nums)
  const pad = 3
  const x = (i: number) => pad + (i / (values.length - 1)) * (width - pad * 2)
  const y = (v: number) => (hi === lo ? height / 2 : height - pad - ((v - lo) / (hi - lo)) * (height - pad * 2))
  const pts = values.flatMap((v, i) => (v === null ? [] : [[x(i), y(v)] as const]))
  const d = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join("")
  const last = pts[pts.length - 1]
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={className} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <defs>
        <linearGradient id={`${uid}s`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d}L${last[0].toFixed(1)},${height}L${pts[0][0].toFixed(1)},${height}Z`} fill={`url(#${uid}s)`} />
      <path d={d} fill="none" stroke="var(--chart-1)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r={2.5} fill="var(--card)" stroke="var(--chart-1)" strokeWidth={1.5} />
    </svg>
  )
}
