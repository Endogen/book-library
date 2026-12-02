/** Insights, data-health report, goals and seed dashboards derived from fixture books, in the real wire shapes. */
import type { Book } from "../../src/lib/api/schemas"
import type { Dashboard, FilterGroup, GoalProgress, Insight } from "../../src/lib/api/schemas/analytics.ts"
import dashboardsSnapshot from "./snapshots/dashboards.json" with { type: "json" }
import { runQuery } from "./engine.ts"

const and = (...children: FilterGroup["children"]): FilterGroup => ({ op: "and", children })
const eq = (field: string, value: unknown) => ({ field, op: "eq" as const, value })

/* ------------------------------------------------------------------ insights */

function topValue(books: Book[], dimension: string) {
  const { rows } = runQuery(books, { measures: ["books"], dimensions: [dimension], sort: [{ by: "books", dir: "desc" }] })
  const top = rows.find((r) => r[dimension] !== "Unknown")
  return top ? { label: String(top[dimension]), count: Number(top.books) } : null
}

type Rule = (books: Book[]) => Insight | null

const categoryShare: Rule = (books) => {
  const top = topValue(books, "category")
  if (!top || books.length === 0) return null
  const share = Math.round((top.count / books.length) * 1000) / 10
  return { id: "composition.category", kind: "composition", title: "Collection mix", text: `${Math.round(share)}% of your books are ${top.label} (${top.count} of ${books.length}).`, value: share, severity: "info", priority: 80, filter: and(eq("category", top.label)), spark: null }
}

const valueChange: Rule = (books) => {
  const { totals } = runQuery(books, { measures: ["value_delta_pct", "value_delta"] })
  const pct = totals.value_delta_pct as number | null
  if (pct === null) return null
  const up = pct >= 0
  return { id: "value.growth", kind: "value", title: "Collection value", text: `Your collection value is ${up ? "up" : "down"} ${Math.abs(pct)}% since purchase (${up ? "+" : "-"}${Math.abs(totals.value_delta as number)} EUR).`, value: pct, severity: up ? "positive" : "attention", priority: 75, filter: and({ field: "live_price", op: "not_null" }, { field: "price", op: "not_null" }), spark: null }
}

const topAuthor: Rule = (books) => {
  const top = topValue(books, "author")
  if (!top) return null
  return { id: "author.most_collected", kind: "author", title: "Most-collected author", text: `${top.label} is your most-collected author (${top.count} books).`, value: top.count, severity: "info", priority: 58, filter: and({ field: "author", op: "in", value: [top.label] }), spark: null }
}

const missingBarcodes: Rule = (books) => {
  const n = books.filter((b) => b.barcode === null).length
  if (n === 0) return null
  return { id: "health.missing_barcode", kind: "health", title: "Missing barcodes", text: `${n} books lack a barcode.`, value: n, severity: "attention", priority: 40, filter: and(eq("has_barcode", false)), spark: null }
}

const backlog: Rule = (books) => {
  const unread = books.filter((b) => b.read_status === "unread").length
  if (unread === 0) return null
  const pace = Math.max(1, books.filter((b) => b.read_status === "read").length)
  const years = Math.round((unread / pace) * 10) / 10
  return { id: "reading.pace", kind: "reading", title: "Reading backlog", text: `${unread} unread books will take you about ${years} years at your pace of ${pace} books a year.`, value: years, severity: "info", priority: 72, filter: and(eq("read_status", "unread")), spark: [0, 1, 0, 2, 1, 0, 0, 1, 2, 0, 1, 1] }
}

export function insights(books: Book[], limit = 12) {
  const items = [categoryShare, valueChange, backlog, topAuthor, missingBarcodes].map((f) => f(books)).filter((i): i is Insight => i !== null)
  return { items: items.sort((a, b) => b.priority - a.priority).slice(0, limit), total_books: books.length }
}

/* -------------------------------------------------------------------- health */

interface Check {
  key: string
  label: string
  description: string
  severity: "info" | "warning" | "critical"
  missing: (b: Book) => boolean
  filter: FilterGroup | null
}

const CHECKS: Check[] = [
  { key: "missing_cover", label: "Missing cover", description: "Books without a cover image", severity: "warning", missing: (b) => b.cover_image_id === null, filter: and(eq("has_cover", false)) },
  { key: "missing_barcode", label: "Missing barcode", description: "Books without an ISBN/EAN barcode", severity: "warning", missing: (b) => b.barcode === null, filter: and(eq("has_barcode", false)) },
  { key: "missing_pages", label: "Missing page count", description: "Books without a page count", severity: "info", missing: (b) => b.page_count === null, filter: and({ field: "pages", op: "is_null" }) },
  { key: "missing_summary", label: "Missing summary", description: "Books without a summary", severity: "info", missing: (b) => !b.summary, filter: and({ field: "summary", op: "is_null" }) },
  { key: "missing_price", label: "Missing purchase price", description: "Books without a purchase price", severity: "info", missing: (b) => b.buy_price === null, filter: and({ field: "price", op: "is_null" }) },
  { key: "missing_category", label: "No category", description: "Books that are not in any category", severity: "warning", missing: (b) => b.categories.length === 0, filter: and({ field: "category", op: "is_null" }) },
  { key: "duplicates", label: "Probable duplicates", description: "Books sharing a normalised title and first author with another book", severity: "critical", missing: () => false, filter: null },
]

export function healthReport(books: Book[]) {
  const checks = CHECKS.map(({ missing, ...c }) => {
    const hits = books.filter(missing)
    return { ...c, count: hits.length, examples: hits.slice(0, 5).map((b) => b.title) }
  })
  const slots = Math.max(1, books.length * (CHECKS.length - 1))
  const issues = checks.reduce((n, c) => n + c.count, 0)
  return { total_books: books.length, score: books.length ? Math.max(0, Math.round((1 - issues / slots) * 100)) : null, checks }
}

/* --------------------------------------------------------------------- goals */

export interface StoredGoals {
  reading_target: number | null
  buying_target: number | null
  buying_budget: number | null
}

function progress(target: number | null, done: number, now: Date, lowerIsBetter = false): GoalProgress | null {
  if (!target) return null
  const start = Date.UTC(now.getUTCFullYear(), 0, 1)
  const fraction = Math.min(1, (now.getTime() - start) / (365 * 86_400_000))
  const expected = Math.round(target * fraction * 100) / 100
  const projected = fraction > 0 ? Math.round((done / fraction) * 100) / 100 : null
  const over = lowerIsBetter && done > target
  const status = over ? "missed" : done >= target && !lowerIsBetter ? "done" : done >= expected ? "on_track" : "behind"
  return { target, done, pct: Math.round((done / target) * 1000) / 10, expected_by_now: expected, projected, status, on_track: status === "on_track" || status === "done" }
}

export function goals(books: Book[], stored: StoredGoals, now = new Date()) {
  const year = String(now.getUTCFullYear())
  const read = books.filter((b) => b.read_status === "read" && (b.read_date ?? "").startsWith(year)).length
  const bought = books.filter((b) => (b.buy_date ?? "").startsWith(year))
  const spend = Math.round(bought.reduce((n, b) => n + Number(b.buy_price ?? 0), 0) * 100) / 100
  return {
    year: now.getUTCFullYear(),
    ...stored,
    reading: progress(stored.reading_target, read, now),
    buying_count: progress(stored.buying_target, bought.length, now),
    buying_spend: progress(stored.buying_budget, spend, now, true),
  }
}

/* ---------------------------------------------------------------- dashboards */

/** The five built-ins exactly as the real backend seeds them (snapshot), with stable ids. */
export function seedDashboards(): Dashboard[] {
  return JSON.parse(JSON.stringify(dashboardsSnapshot)) as Dashboard[]
}
