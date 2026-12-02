/** Pure helpers for the live-market section: deltas, series and labels. */
import type { Availability, PricePoint } from "@/lib/api/schemas"

export interface PriceDelta {
  /** current - base, in currency units (rounded to cents). */
  amount: number
  /** Percentage change relative to base; null when base is 0. */
  percent: number | null
  direction: "up" | "down" | "flat"
}

/** Change of `current` against `base` (purchase price or earlier quote). Null when either side is unknown. */
export function priceDelta(current: number | null, base: number | null): PriceDelta | null {
  if (current === null || base === null) return null
  const amount = Math.round((current - base) * 100) / 100
  const percent = base === 0 ? null : Math.round(((current - base) / base) * 1000) / 10
  return { amount, percent, direction: amount > 0 ? "up" : amount < 0 ? "down" : "flat" }
}

/** "+€12.50 (+8.4%)" / "−€3.00 (−2.1%)" / "no change". Uses a true minus sign. */
export function formatDelta(delta: PriceDelta, format: (value: number) => string): string {
  if (delta.direction === "flat") return "no change"
  const sign = delta.direction === "up" ? "+" : "−"
  const money = `${sign}${format(Math.abs(delta.amount))}`
  if (delta.percent === null) return money
  return `${money} (${sign}${Math.abs(delta.percent).toFixed(1)}%)`
}

export interface SeriesPoint {
  t: number
  price: number
  label: string
}

/** Chronological points with a numeric price, ready for a chart. */
export function priceSeries(history: readonly PricePoint[]): SeriesPoint[] {
  return history
    .filter((p): p is PricePoint & { price: number } => p.price !== null)
    .map((p) => ({ t: Date.parse(p.checked_at), price: p.price, label: p.checked_at }))
    .filter((p) => Number.isFinite(p.t))
    .sort((a, b) => a.t - b.t)
}

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  in_stock: "In stock",
  out_of_stock: "Out of stock",
  unknown: "Availability unknown",
  preorder: "Pre-order",
  used_only: "Used copies only",
}

export type AvailabilityTone = "positive" | "negative" | "neutral" | "notice"
export const AVAILABILITY_TONE: Record<Availability, AvailabilityTone> = {
  in_stock: "positive",
  out_of_stock: "negative",
  unknown: "neutral",
  preorder: "notice",
  used_only: "notice",
}

/** Hostname for display ("www." stripped); null for anything that is not an http(s) URL. */
export function sourceHost(url: string | null): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    if (u.protocol !== "http:" && u.protocol !== "https:") return null
    return u.hostname.replace(/^www\./, "")
  } catch {
    return null
  }
}
