import { categorical } from "@/lib/chart-tokens"
import type { SeriesData } from "../model/chart-data"
import type { ChartInteraction, TipContent } from "./kit"

/** Colour of marks when a chart has a single series (kept in one place so the house style can change). */
export const SINGLE_COLOR = "var(--chart-1)"

export interface ChartProps {
  data: SeriesData
  /** Formats the value of series `s` (compact = short axis form). */
  fmt: (s: number, value: number | null, compact?: boolean) => string
  interaction?: ChartInteraction
  /** Series colour overrides from the widget's `viz.colors`. */
  colors?: string[]
  showValues?: boolean
  /** Human text for the previous period series ("previous year"). */
  compareLabel?: string
  label: string
  enumKeys?: ReadonlySet<string>
  /** Locale of dates and percentages (the owner's setting). */
  locale?: string
}

export function seriesColor(i: number, count: number, colors?: string[]): string {
  const custom = colors?.[i]
  if (custom) return custom
  return count === 1 ? SINGLE_COLOR : categorical(i)
}

/** Colour of one series within a chart, except "Other" which is always neutral. */
export function colorOf(data: SeriesData, i: number, colors?: string[]): string {
  return data.series[i]?.key === "Other" ? "var(--chart-axis)" : seriesColor(i, data.series.length, colors)
}

export function tipFor(props: ChartProps, c: number, hint?: string): TipContent {
  const { data, fmt, colors, compareLabel } = props
  return {
    title: data.categories[c].label,
    rows: data.series.map((s, i) => ({
      color: colorOf(data, i, colors),
      label: s.label,
      value: fmt(i, data.values[i][c]),
      note: data.compare ? `${compareLabel ?? "before"}: ${fmt(i, data.compare[i][c])}` : undefined,
    })),
    hint,
  }
}

export const CLICK_HINT = "Click to filter · Shift-click for actions"

/** Colour of the i-th category when categories (slices, cells) carry the colour, not series. */
export function categoryColor(label: string, i: number, colors?: string[]): string {
  if (label === "Other" || label === "Unknown") return "var(--chart-axis)"
  return colors?.[i] ?? categorical(i)
}
