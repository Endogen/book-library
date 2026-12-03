/** Small geometry helpers shared by the SVG charts. */
import { scaleLinear } from "d3-scale"
import type { Cat, SeriesData } from "../model/chart-data"
import { formatDimensionLabel } from "../model/format"

/** Rough text width for layout (Geist at `size` px). Charts only need an estimate for margins and label thinning. */
export const textWidth = (text: string, size = 11): number => text.length * size * 0.56

/** Truncates `text` to fit `maxPx`, adding an ellipsis. */
export function fitText(text: string, maxPx: number, size = 11): string {
  const max = Math.max(1, Math.floor(maxPx / (size * 0.56)))
  return text.length <= max ? text : `${text.slice(0, Math.max(1, max - 1))}…`
}

/** Nice linear scale from 0 to the maximum of `values` (with headroom), plus its tick values. */
export function linearScale(values: (number | null)[], range: [number, number], opts: { includeZero?: boolean; ticks?: number; integer?: boolean } = {}) {
  const nums = values.filter((v): v is number => v !== null)
  const lo = opts.includeZero === false ? Math.min(...nums, Infinity) : Math.min(0, ...nums)
  const top = Math.max(...nums, lo + 1e-9, 1e-9)
  // Nothing but zeros: give the axis a unit of height so it does not collapse into repeated 0 ticks.
  const hi = top <= 1e-9 ? 1 : top
  const wanted = opts.ticks ?? 4
  // Whole-number measures (books, pages) never get fractional gridlines: few books means few ticks.
  const count = opts.integer ? Math.max(1, Math.min(wanted, Math.ceil(hi))) : wanted
  const scale = scaleLinear().domain([Number.isFinite(lo) ? lo : 0, hi]).range(range).nice(count)
  const ticks = scale.ticks(count)
  return { scale, ticks: opts.integer ? ticks.filter(Number.isInteger) : ticks }
}

/** Short axis label of a category (periods as "Mar ’26"). */
export function axisLabel(cat: Cat, data: Pick<SeriesData, "dimension">, enumKeys?: ReadonlySet<string>, locale?: string): string {
  const dim = data.dimension
  if (!dim?.grain) return cat.label
  return formatDimensionLabel(cat.raw, { key: dim.key, grain: dim.grain, short: true, locale, enumLike: enumKeys?.has(dim.key) })
}

/** Every k-th index so labels of width `labelPx` do not collide on a band of `step` px. */
export const labelEvery = (step: number, labelPx: number): number => Math.max(1, Math.ceil(labelPx / Math.max(step, 1)))

/** True when every series is a whole-number measure (the default format is integer). */
export const isIntegerData = (data: Pick<SeriesData, "series">): boolean => data.series.every((s) => (s.format ?? "integer") === "integer")
