/** Pure helpers for the book page's reading log, lending and quotes (docs/design/book-records.md). */
import type { Loan, Reading } from "@/lib/api/schemas"
import { readingPercent } from "@/lib/reading-progress"

const DAY_MS = 86_400_000
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`)

/** Where the bookmark is: the page, and the share of the book when its length is known. */
export function progressOf(page: number | null, total: number | null): { page: number; total: number | null; percent: number | null } | null {
  if (page === null) return null
  return total ? { page, total, percent: readingPercent(page, total) } : { page, total: null, percent: null }
}

/** "Mar 18, 2024": a calendar day, printed in UTC so no time zone moves it. */
export function shortDate(day: string | null, opts: { year?: boolean } = {}): string | null {
  if (!day || !ISO_DAY.test(day)) return day
  return new Date(utc(day)).toLocaleDateString("en", { month: "short", day: "numeric", year: opts.year === false ? undefined : "numeric", timeZone: "UTC" })
}

/** "Mar 3 – Apr 12, 2024", "Since Mar 3, 2024", "Finished Apr 12, 2024". */
export function dateRange(from: string | null, to: string | null): string | null {
  if (from && to) {
    const sameYear = from.slice(0, 4) === to.slice(0, 4)
    return `${shortDate(from, { year: !sameYear })} – ${shortDate(to)}`
  }
  if (from) return `Since ${shortDate(from)}`
  return to ? `Finished ${shortDate(to)}` : null
}

export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / DAY_MS)

/** Days spent on a read, both ends included; null unless both are known. */
export function readingDays(r: Pick<Reading, "started_on" | "finished_on">): number | null {
  return r.started_on && r.finished_on ? daysBetween(r.started_on, r.finished_on) + 1 : null
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`

/** "12 days", "6 weeks", "4 months", "2 years". */
export function spanLabel(days: number): string {
  const d = Math.max(0, Math.round(days))
  if (d < 21) return plural(d, "day")
  if (d < 60) return plural(Math.round(d / 7), "week")
  if (d < 730) return plural(Math.round(d / 30.44), "month")
  return plural(Math.round(d / 365.25), "year")
}

/** An end may not come before its start (blank ends always pass). */
export const validDates = (from: string | null | undefined, to: string | null | undefined) => !from || !to || to >= from

/** The server lists the log oldest first; the page shows the newest on top. */
export const newestFirst = <T>(rows: readonly T[]): T[] => [...rows].reverse()

/** "Read twice", "Read 3 times" once there is more than one finished read. */
export function readCountLabel(readings: readonly Pick<Reading, "outcome">[]): string | null {
  const done = readings.filter((r) => r.outcome === "read").length
  if (done < 2) return null
  return done === 2 ? "Read twice" : `Read ${done} times`
}

function dueText(days: number): string {
  if (days === 0) return "today"
  if (days === 1) return "tomorrow"
  return `in ${spanLabel(days)}`
}

/** What the page says about a loan today: how long it has been out, when it is due, how late it is. */
export function loanStatus(loan: Loan, today: string) {
  const open = loan.returned_on === null
  const end = loan.returned_on ?? today
  const outFor = loan.lent_on ? spanLabel(daysBetween(loan.lent_on, end)) : null
  const left = open && loan.due_on ? daysBetween(today, loan.due_on) : null
  const overdue = left !== null && left < 0
  return {
    open,
    overdue,
    outFor,
    dueIn: left !== null && !overdue ? dueText(left) : null,
    overdueBy: overdue ? spanLabel(-left) : null,
  }
}
