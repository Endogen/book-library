/** Bucketing of numeric dimensions (rating, pages, price): the backend's `services/analytics/buckets.py`. */
import type { LabelStyle } from "./semantic.ts"

export const TARGET_BUCKETS = 8
const DASH = "–"

/** Either a fixed `step` (`floor(value / step)`) or explicit `edges` (index = how many edges are <= value). */
export interface BucketScheme {
  step?: number
  edges?: number[]
  style: LabelStyle
}

/** Decimal-safe: 0.1 * 3 must read 0.3. */
const tidy = (n: number) => Number(n.toFixed(9))
const fmt = (n: number) => String(tidy(n))

/** A 1/2/5 x 10^n step giving at most about TARGET_BUCKETS buckets across [low, high]. */
export function niceStep(low: number, high: number, minimum = 1): number {
  const span = high - low
  if (span <= 0) return minimum
  const raw = span / TARGET_BUCKETS
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * magnitude).find((candidate) => candidate >= raw) as number
  return Math.max(tidy(step), minimum)
}

export function bucketIndex(scheme: BucketScheme, value: number): number {
  if (scheme.edges) return scheme.edges.filter((edge) => edge <= value).length
  return Math.floor(tidy(value / (scheme.step as number)))
}

/** Half-open `[low, high)`; `null` marks an open end. */
export function bounds(scheme: BucketScheme, index: number): [number | null, number | null] {
  if (scheme.edges) return [index > 0 ? scheme.edges[index - 1] : null, index < scheme.edges.length ? scheme.edges[index] : null]
  const step = scheme.step as number
  return [tidy(index * step), tidy((index + 1) * step)]
}

export function bucketLabel(scheme: BucketScheme, index: number): string {
  const [low, high] = bounds(scheme, index)
  if (low === null) return high === null ? "all" : `< ${fmt(high)}`
  if (high === null) return `${fmt(low)}+`
  if (scheme.style === "floor") return low.toFixed(1)
  if (scheme.style === "inclusive") return `${fmt(low)}${DASH}${fmt(high - 1)}`
  return `${fmt(low)}${DASH}${fmt(high)}`
}

/** The drill-down filter of a bucket: `gte low` and `lt high`, either end omitted when open. */
export function bucketDrill(scheme: BucketScheme, index: number, key: string) {
  const [low, high] = bounds(scheme, index)
  return [...(low === null ? [] : [{ field: key, op: "gte" as const, value: low }]), ...(high === null ? [] : [{ field: key, op: "lt" as const, value: high }])]
}
