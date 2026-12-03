/** "3 hours ago", "in 2 days": relative time for timestamps shown in the market section. Pure and locale-aware. */
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
]

export function relativeTime(iso: string | null, now: number = Date.now(), locale = "en"): string | null {
  if (!iso) return null
  const then = Date.parse(iso)
  if (!Number.isFinite(then)) return null
  const seconds = Math.round((then - now) / 1000)
  if (Math.abs(seconds) < 45) return "just now"
  const fmt = new Intl.RelativeTimeFormat(locale, { numeric: "auto" })
  for (const [unit, size] of STEPS) {
    if (Math.abs(seconds) >= size) return fmt.format(Math.round(seconds / size), unit)
  }
  return fmt.format(Math.round(seconds / 60), "minute")
}

/** "2024", "2024-03" and "2024-03-18": the precisions a book's dates come in. */
const PARTIAL_DATE = /^\d{4}(-\d{2}(-\d{2})?)?$/

/**
 * A book's date as people read it ("March 18, 2024"), at the precision it was given. A calendar date is not an instant:
 * it is read and printed in UTC, so no time zone can move it to the day or month before.
 */
export function calendarDate(value: string | null, locale = "en"): string | null {
  if (!value) return null
  const parts = PARTIAL_DATE.exec(value)
  if (parts && !parts[1]) return value
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString(locale, { year: "numeric", month: "long", day: !parts || parts[2] ? "numeric" : undefined, ...(parts ? { timeZone: "UTC" } : null) })
}

const pad = (n: number) => String(n).padStart(2, "0")

/** `YYYY-MM-DD` for the day it is on the owner's clock, for file names (`toISOString` gives the UTC day, which can be the wrong date near midnight). */
export function localDateStamp(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
