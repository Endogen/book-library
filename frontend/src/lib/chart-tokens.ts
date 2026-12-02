/**
 * Chart colour access. The palettes live in `globals.css` (`--chart-1..8`, `--seq-1..7`, `--div-1..7`,
 * light + dark); this file only turns an index or a value into a `var(--token)` reference, so chart
 * code never hard-codes a colour and themes switch for free (SVG `fill`/`stroke` accept `var()`).
 */

export const CATEGORICAL_COUNT = 8
export const SEQUENTIAL_STEPS = 7
export const DIVERGING_STEPS = 7

/** Colour of the n-th series. Wraps after 8; group the tail into "Other" before that. */
export const categorical = (index: number): string => `var(--chart-${(((index % CATEGORICAL_COUNT) + CATEGORICAL_COUNT) % CATEGORICAL_COUNT) + 1})`

export const categoricalPalette = (n: number): string[] => Array.from({ length: n }, (_, i) => categorical(i))

const clamp01 = (t: number) => (Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0)
const stepOf = (t: number, steps: number) => Math.min(steps, Math.floor(clamp01(t) * steps) + 1)

/** `t` in 0..1 (low to high) -> sequential ramp colour. */
export const sequential = (t: number): string => `var(--seq-${stepOf(t, SEQUENTIAL_STEPS)})`

/** `t` in 0..1 (negative to positive, 0.5 = neutral) -> diverging ramp colour. */
export const diverging = (t: number): string => `var(--div-${stepOf(t, DIVERGING_STEPS)})`

/** Normalises `value` within `[min, max]`; a flat domain maps to the middle. */
export function normalise(value: number, min: number, max: number): number {
  return max === min ? 0.5 : clamp01((value - min) / (max - min))
}

/** Sequential colour of `value` in `[min, max]`. */
export const sequentialFor = (value: number, min: number, max: number): string => sequential(normalise(value, min, max))

/** Diverging colour of `value`, symmetric around `midpoint` (default 0) so equal magnitudes get equal intensity. */
export function divergingFor(value: number, extent: number, midpoint = 0): string {
  const span = Math.abs(extent)
  return span === 0 ? diverging(0.5) : diverging(0.5 + (value - midpoint) / (2 * span))
}

export const CHART_VARS = {
  grid: "var(--chart-grid)",
  axis: "var(--chart-axis)",
  positive: "var(--chart-positive)",
  negative: "var(--chart-negative)",
} as const
