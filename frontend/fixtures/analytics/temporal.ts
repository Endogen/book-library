/** Calendar arithmetic of the mock engine: the backend's `services/analytics/temporal.py` over ISO date strings. */
import type { DateRange, TimeGrain } from "../../src/lib/api/schemas/analytics.ts"
import { DAY_MS } from "./semantic.ts"

export interface Window {
  from: string
  to: string
}

export const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
export const addDays = (iso: string, days: number) => toIso(toMs(iso) + days * DAY_MS)
const daysIn = (year: number, month0: number) => new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate()

/** Whole months later (or earlier), the day clamped to the target month (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number)
  const index = y * 12 + (m - 1) + months
  const [year, month0] = [Math.floor(index / 12), ((index % 12) + 12) % 12]
  return toIso(Date.UTC(year, month0, Math.min(d, daysIn(year, month0))))
}

const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`

export function resolveRange(range: DateRange | null | undefined, today: string): Window | null {
  if (!range || range === "all") return null
  if (typeof range !== "string") return range
  const starts: Record<string, string> = {
    last_30d: addDays(today, -29),
    last_90d: addDays(today, -89),
    ytd: `${today.slice(0, 4)}-01-01`,
    last_12m: addMonths(monthStart(today), -11),
  }
  return { from: starts[range], to: today }
}

export function previousWindow(window: Window, mode: "previous_period" | "previous_year"): Window {
  if (mode === "previous_year") return { from: addMonths(window.from, -12), to: addMonths(window.to, -12) }
  const days = Math.round((toMs(window.to) - toMs(window.from)) / DAY_MS) + 1
  return { from: addDays(window.from, -days), to: addDays(window.from, -1) }
}

export function periodStart(iso: string, grain: TimeGrain): string {
  const [y, m] = iso.split("-").map(Number)
  if (grain === "year") return `${y}-01-01`
  if (grain === "quarter") return `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0")}-01`
  if (grain === "month") return monthStart(iso)
  if (grain === "week") return addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7))
  return iso
}

export function nextPeriod(start: string, grain: TimeGrain): string {
  if (grain === "day") return addDays(start, 1)
  if (grain === "week") return addDays(start, 7)
  return addMonths(start, { month: 1, quarter: 3, year: 12 }[grain])
}

export const periodEnd = (start: string, grain: TimeGrain) => addDays(nextPeriod(start, grain), -1)

const MAX_DAYS: Record<TimeGrain, number> = { day: 1, week: 7, month: 31, quarter: 92, year: 366 }

/** Every period start from the period of `from` to the period of `to`; null when that is more than `limit` periods. */
export function periodSeries(from: string, to: string, grain: TimeGrain, limit: number): string[] | null {
  if (Math.floor((toMs(to) - toMs(from)) / DAY_MS / MAX_DAYS[grain]) > limit) return null
  const out: string[] = []
  for (let p = periodStart(from, grain); p <= to; p = nextPeriod(p, grain)) {
    out.push(p)
    if (out.length > limit) return null
  }
  return out
}
