"use client"

import { scaleBand } from "d3-scale"
import { sequentialFor } from "@/lib/chart-tokens"
import type { HeatGrid, SeriesData } from "../model/chart-data"
import { formatUtcDate } from "../model/format"
import { fitText, textWidth } from "./axis"
import { ChartViewport, markProps, useRovingMarks, type ChartInteraction, type Size } from "./kit"
import { MarkGroup, type TipHelpers } from "./mark"
import { CLICK_HINT } from "./types"

export interface HeatmapProps {
  grid: HeatGrid
  fmt: (v: number | null, compact?: boolean) => string
  measureLabel: string
  interaction?: ChartInteraction
  label: string
}

type Inner = HeatmapProps & { size: Size; helpers: TipHelpers }

export function HeatmapChart(props: HeatmapProps) {
  return (
    <ChartViewport selecting={(props.interaction?.selected?.size ?? 0) > 0} label={props.label}>
      {(size, helpers) => <Grid {...props} size={size} helpers={helpers} />}
    </ChartViewport>
  )
}

function Grid(props: Inner) {
  const { grid, fmt, size, interaction, helpers, measureLabel } = props
  const left = Math.min(size.width * 0.3, Math.max(...grid.ys.map((y) => textWidth(y.label, 11)), 24) + 10)
  const top = 22
  const innerW = Math.max(10, size.width - left - 4)
  const innerH = Math.max(10, size.height - top - 4)
  const x = scaleBand<number>().domain(grid.xs.map((_, i) => i)).range([left, left + innerW]).paddingInner(0.08)
  const y = scaleBand<number>().domain(grid.ys.map((_, i) => i)).range([top, top + innerH]).paddingInner(0.08)
  const showValues = x.bandwidth() >= 30 && y.bandwidth() >= 18
  const everyX = Math.max(1, Math.ceil((Math.max(...grid.xs.map((c) => textWidth(c.label, 11)), 10) + 4) / x.step()))
  return (
    <svg width={size.width} height={size.height} role="img" aria-label={props.label} className="block">
      {grid.xs.map((c, i) =>
        i % everyX === 0 ? (
          <text key={`x${i}`} x={(x(i) ?? 0) + x.bandwidth() / 2} y={14} textAnchor="middle" className="fill-muted-foreground text-[11px]">
            {fitText(c.label, x.step() * everyX, 11)}
          </text>
        ) : null,
      )}
      {grid.ys.map((c, i) => (
        <text key={`y${i}`} x={left - 6} y={(y(i) ?? 0) + y.bandwidth() / 2} textAnchor="end" dominantBaseline="central" className="fill-muted-foreground text-[11px]">
          {fitText(c.label, left - 8, 11)}
        </text>
      ))}
      {grid.cells.map((cell, k) => (
        <MarkGroup
          key={cell.row}
          row={cell.row}
          label={`${grid.xs[cell.x].label}, ${grid.ys[cell.y].label}: ${fmt(cell.value)}`}
          interaction={interaction}
          tabbable={k === 0}
          helpers={helpers}
          content={{ title: `${grid.xs[cell.x].label} · ${grid.ys[cell.y].label}`, rows: [{ label: measureLabel, value: fmt(cell.value) }], hint: interaction?.onMark ? CLICK_HINT : undefined }}
        >
          <rect x={x(cell.x)} y={y(cell.y)} width={x.bandwidth()} height={y.bandwidth()} fill={cell.value ? sequentialFor(cell.value, 0, grid.max) : "var(--muted)"} stroke="var(--card)" className="a-fade" style={{ ["--i" as string]: cell.x + cell.y }} />
          {showValues && cell.value ? (
            <text x={(x(cell.x) ?? 0) + x.bandwidth() / 2} y={(y(cell.y) ?? 0) + y.bandwidth() / 2} textAnchor="middle" dominantBaseline="central" className="a-halo fill-foreground text-[10px]" pointerEvents="none">
              {fmt(cell.value, true)}
            </text>
          ) : null}
        </MarkGroup>
      ))}
    </svg>
  )
}

/* ------------------------------------------------------------------ calendar */

export interface CalendarProps {
  data: SeriesData
  fmt: (v: number | null, compact?: boolean) => string
  measureLabel: string
  interaction?: ChartInteraction
  label: string
  /** Locale of day and month names (the owner's setting). */
  locale?: string
}

const DAY_MS = 86_400_000
const CELL = 13
const GAP = 3
const LEFT = 28
const TOP = 22
const toDay = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS)
const weekdayOf = (day: number) => (day + 3) % 7 // 1970-01-01 was a Thursday; Monday = 0
const dayText = (day: number, locale?: string) => formatUtcDate(day * DAY_MS, locale, { day: "numeric", month: "short", year: "numeric" })
/** Mon, Wed, Fri in the locale; the grid starts on a Monday (1970-01-05 was one). */
const weekdayText = (index: number, locale?: string) => formatUtcDate(Date.UTC(1970, 0, 5 + index), locale, { weekday: "short" })

interface Calendar {
  first: number
  last: number
  start: number
  weeks: number
  max: number
  byDay: Map<number, number>
}

function calendarOf(data: SeriesData): Calendar | null {
  const byDay = new Map(data.categories.map((c, i) => [toDay(String(c.raw)), i]))
  const days = [...byDay.keys()]
  if (days.length === 0) return null
  const first = Math.min(...days)
  const last = Math.max(...days)
  const start = first - weekdayOf(first)
  return { first, last, start, byDay, weeks: Math.floor((last - start) / 7) + 1, max: Math.max(1, ...(data.values[0] ?? []).map((v) => v ?? 0)) }
}

interface CellProps {
  day: number
  k: number
  cal: Calendar
  data: SeriesData
  fmt: CalendarProps["fmt"]
  measureLabel: string
  interaction?: ChartInteraction
  locale?: string
}

function Day({ day, k, cal, data, fmt, measureLabel, interaction, locale }: CellProps) {
  const idx = cal.byDay.get(day)
  const value = idx === undefined ? 0 : (data.values[0][idx] ?? 0)
  const row = idx === undefined ? -2 : data.rows[0][idx]
  const text = `${dayText(day, locale)}: ${fmt(value)} ${measureLabel}`
  return (
    <rect
      x={LEFT + Math.floor(k / 7) * (CELL + GAP)}
      y={TOP + (k % 7) * (CELL + GAP)}
      width={CELL}
      height={CELL}
      fill={value > 0 ? sequentialFor(value, 0, cal.max) : "var(--muted)"}
      stroke="var(--border)"
      strokeWidth={0.5}
      {...(markProps(row, text, interaction, day === cal.first) as object)}
      aria-label={text}
    >
      <title>{text}</title>
    </rect>
  )
}

/** GitHub-style calendar of one value per day (reading or acquisition by day). */
export function CalendarHeatmap({ data, fmt, measureLabel, interaction, label, locale }: CalendarProps) {
  const cal = calendarOf(data)
  const onKeyDown = useRovingMarks()
  if (!cal) return null
  const cells = Array.from({ length: cal.weeks * 7 }, (_, k) => ({ k, day: cal.start + k })).filter((c) => c.day >= cal.first && c.day <= cal.last)
  return (
    <div className="a-chart h-full overflow-x-auto overflow-y-hidden" data-selecting={(interaction?.selected?.size ?? 0) > 0 ? "true" : undefined} onKeyDown={onKeyDown}>
      <svg width={LEFT + cal.weeks * (CELL + GAP)} height={TOP + 7 * (CELL + GAP)} role="img" aria-label={label} className="block">
        {[0, 2, 4].map((weekday, i) => (
          <text key={weekday} x={0} y={TOP + i * 2 * (CELL + GAP) + CELL / 2} dominantBaseline="central" className="fill-muted-foreground text-[10px]">
            {weekdayText(weekday, locale)}
          </text>
        ))}
        {Array.from({ length: cal.weeks }, (_, w) => {
          const date = new Date((cal.start + w * 7) * DAY_MS)
          return date.getUTCDate() <= 7 ? (
            <text key={`m${w}`} x={LEFT + w * (CELL + GAP)} y={12} className="fill-muted-foreground text-[10px]">
              {formatUtcDate(date.getTime(), locale, { month: "short" })}
            </text>
          ) : null
        })}
        {cells.map(({ k, day }) => (
          <Day key={day} day={day} k={k} cal={cal} data={data} fmt={fmt} measureLabel={measureLabel} interaction={interaction} locale={locale} />
        ))}
      </svg>
    </div>
  )
}
