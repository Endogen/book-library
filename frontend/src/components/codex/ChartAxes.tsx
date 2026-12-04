interface ValueGridProps {
  /** Tick values, already nice (d3 `scale.ticks()`). */
  ticks: readonly number[]
  /** Value to pixel row. */
  y: (value: number) => number
  /** Left edge of the plot: labels end 6px before it. */
  left: number
  /** Plot width. */
  width: number
  format: (value: number) => string
  /** `stroke-dasharray` of the gridlines; solid when omitted. */
  dash?: string
}

/** Horizontal gridlines with right-aligned value labels on the left, for an SVG chart. */
export function ValueGrid({ ticks, y, left, width, format, dash }: ValueGridProps) {
  return (
    <>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={left + width} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth={1} strokeDasharray={dash} />
          <text x={left - 6} y={y(t)} textAnchor="end" dominantBaseline="central" className="fill-muted-foreground text-[11px]" style={{ fontVariantNumeric: "tabular-nums" }}>
            {format(t)}
          </text>
        </g>
      ))}
    </>
  )
}
