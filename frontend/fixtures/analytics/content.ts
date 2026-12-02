/** Insights, data-health report, goals and seed dashboards derived from fixture books. */
import type { Book } from "../../src/lib/api/schemas"
import type { AnalyticsQuery, FilterGroup } from "../../src/lib/api/schemas/analytics.ts"
import { runQuery } from "./engine.ts"

type Tone = "neutral" | "positive" | "negative" | "attention"
interface Insight {
  id: string
  kind: string
  title: string
  body: string
  value: string | number | null
  tone: Tone
  rank: number
  filter: FilterGroup | null
}

const and = (...children: FilterGroup["children"]): FilterGroup => ({ op: "and", children })
const eq = (field: string, value: unknown) => ({ field, op: "eq" as const, value })

/* ------------------------------------------------------------------ insights */

function topValue(books: Book[], dimension: string) {
  const { rows } = runQuery(books, { measures: ["books"], dimensions: [dimension], sort: [{ by: "books", dir: "desc" }] })
  const top = rows.find((r) => r[dimension] !== "Unknown")
  return top ? { label: String(top[dimension]), count: Number(top.books) } : null
}

function categoryShare(books: Book[]): Insight | null {
  const top = topValue(books, "category")
  if (!top || books.length === 0) return null
  const share = Math.round((top.count / books.length) * 100)
  return { id: "category-share", kind: "composition", title: `${share}% of your books are ${top.label}`, body: `${top.count} of ${books.length} volumes carry the category ${top.label}.`, value: `${share}%`, tone: "neutral", rank: 1, filter: and(eq("category", top.label)) }
}

function valueChange(books: Book[]): Insight | null {
  const { totals } = runQuery(books, { measures: ["value_delta_pct", "value_delta"] })
  const pct = totals.value_delta_pct as number | null
  if (pct === null) return null
  const up = pct >= 0
  return { id: "value-delta", kind: "value", title: `Collection value is ${up ? "up" : "down"} ${Math.abs(pct)}% since purchase`, body: `Market prices put the collection ${Math.abs(totals.value_delta as number)} EUR ${up ? "above" : "below"} what you paid.`, value: `${up ? "+" : ""}${pct}%`, tone: up ? "positive" : "negative", rank: 2, filter: null }
}

function topAuthor(books: Book[]): Insight | null {
  const top = topValue(books, "author")
  if (!top) return null
  return { id: "top-author", kind: "authors", title: `${top.label} is your most-collected author (${top.count})`, body: `${top.count} books by ${top.label}.`, value: top.count, tone: "neutral", rank: 3, filter: and(eq("author", top.label)) }
}

function missingBarcodes(books: Book[]): Insight | null {
  const n = books.filter((b) => b.barcode === null).length
  if (n === 0) return null
  return { id: "no-barcode", kind: "quality", title: `${n} books lack a barcode`, body: "Scanning them makes duplicate detection and price tracking work.", value: n, tone: "attention", rank: 4, filter: and(eq("has_barcode", false)) }
}

function backlog(books: Book[]): Insight | null {
  const unread = books.filter((b) => b.read_status === "unread").length
  const readPerYear = Math.max(1, books.filter((b) => b.read_status === "read").length)
  if (unread === 0) return null
  const years = Math.round((unread / readPerYear) * 10) / 10
  return { id: "backlog", kind: "reading", title: `Your unread backlog is about ${years} years at the current pace`, body: `${unread} unread books against ${readPerYear} finished.`, value: unread, tone: "attention", rank: 5, filter: and(eq("read_status", "unread")) }
}

export function insights(books: Book[]): Insight[] {
  return [categoryShare, valueChange, topAuthor, missingBarcodes, backlog].map((f) => f(books)).filter((i): i is Insight => i !== null)
}

/* -------------------------------------------------------------------- health */

const CHECKS: { key: string; label: string; description: string; severity: "info" | "warning" | "critical"; missing: (b: Book) => boolean; filter: FilterGroup | null }[] = [
  { key: "no_cover", label: "Missing cover", description: "Books drawn with a generated cover.", severity: "info", missing: (b) => b.cover_image_id === null, filter: and(eq("has_cover", false)) },
  { key: "no_barcode", label: "Missing barcode", description: "Cannot be matched against providers.", severity: "warning", missing: (b) => b.barcode === null, filter: and(eq("has_barcode", false)) },
  { key: "no_pages", label: "Missing page count", description: "Reading stats skip these.", severity: "info", missing: (b) => b.page_count === null, filter: and({ field: "pages", op: "is_null" }) },
  { key: "no_summary", label: "Missing summary", description: "Nothing to show on the detail page.", severity: "info", missing: (b) => !b.summary, filter: null },
  { key: "no_price", label: "Missing price", description: "Not counted in collection value.", severity: "warning", missing: (b) => b.buy_price === null, filter: and({ field: "price", op: "is_null" }) },
  { key: "no_category", label: "Without category", description: "Invisible in category breakdowns.", severity: "info", missing: (b) => b.categories.length === 0, filter: and({ field: "category", op: "is_null" }) },
]

export function healthReport(books: Book[]) {
  const checks = CHECKS.map(({ missing, ...c }) => ({ ...c, count: books.filter(missing).length }))
  const issues = checks.reduce((a, c) => a + c.count, 0)
  const slots = Math.max(1, books.length * CHECKS.length)
  return { total_books: books.length, score: Math.round((1 - issues / slots) * 100), checks }
}

/* --------------------------------------------------------------------- goals */

export function goals(books: Book[], stored: { reading_target: number | null; buying_target: number | null }) {
  const thisYear = String(new Date().getUTCFullYear())
  return {
    year: Number(thisYear),
    reading_target: stored.reading_target,
    reading_done: books.filter((b) => (b.read_date ?? "").startsWith(thisYear)).length,
    buying_target: stored.buying_target,
    buying_done: books.filter((b) => (b.buy_date ?? "").startsWith(thisYear)).length,
  }
}

/* ---------------------------------------------------------------- dashboards */

let widgetSeq = 0
function widget(type: string, title: string, query: AnalyticsQuery, layout: [number, number, number, number], viz: Record<string, unknown> = {}) {
  const [x, y, w, h] = layout
  return { id: `w${++widgetSeq}`, type, title, query: { filter: and(), ...query }, viz, layout: { x, y, w, h } }
}

export function seedDashboards() {
  widgetSeq = 0
  const base = { icon: null, is_default: false, global_filter: and(), date_range: "all" as const }
  return [
    {
      ...base, id: "overview", name: "Overview", icon: "layout-dashboard", is_default: true,
      widgets: [
        widget("kpi", "Books", { measures: ["books"], compare: "previous_period" }, [0, 0, 3, 2]),
        widget("kpi", "Collection value", { measures: ["live_value"], compare: "previous_period" }, [3, 0, 3, 2]),
        widget("kpi", "Average rating", { measures: ["avg_rating"] }, [6, 0, 3, 2]),
        widget("kpi", "Read", { measures: ["read_pct"] }, [9, 0, 3, 2]),
        widget("donut", "By category", { measures: ["books"], dimensions: ["category"], limit: 8 }, [0, 2, 4, 5]),
        widget("column", "Added over time", { measures: ["books"], dimensions: ["added_at"], time_grain: "month", sort: [{ by: "added_at", dir: "asc" }] }, [4, 2, 8, 5]),
        widget("leaderboard", "Top authors", { measures: ["books"], dimensions: ["author"], limit: 8 }, [0, 7, 6, 5]),
        widget("bar", "Rarity", { measures: ["books"], dimensions: ["rarity"] }, [6, 7, 6, 5]),
      ],
    },
    {
      ...base, id: "reading", name: "Reading", icon: "book-open",
      widgets: [
        widget("kpi", "Pages read", { measures: ["pages_read"] }, [0, 0, 4, 2]),
        widget("kpi", "Completion rate", { measures: ["completion_rate"] }, [4, 0, 4, 2]),
        widget("kpi", "Finished", { measures: ["books"], filter: and(eq("read_status", "read")) }, [8, 0, 4, 2]),
        widget("donut", "Status", { measures: ["books"], dimensions: ["read_status"] }, [0, 2, 5, 5]),
        widget("line", "Finished per month", { measures: ["books"], dimensions: ["finished_at"], time_grain: "month", sort: [{ by: "finished_at", dir: "asc" }] }, [5, 2, 7, 5]),
      ],
    },
    {
      ...base, id: "collecting", name: "Collecting & Value", icon: "gem",
      widgets: [
        widget("kpi", "Spent", { measures: ["spent"] }, [0, 0, 4, 2]),
        widget("kpi", "Value", { measures: ["live_value"] }, [4, 0, 4, 2]),
        widget("kpi", "Change", { measures: ["value_delta_pct"] }, [8, 0, 4, 2]),
        widget("bar", "Value by rarity", { measures: ["live_value"], dimensions: ["rarity"] }, [0, 2, 6, 5]),
        widget("histogram", "Price distribution", { measures: ["books"], dimensions: ["price"] }, [6, 2, 6, 5]),
      ],
    },
    {
      ...base, id: "authors", name: "Authors & Series", icon: "pen-line",
      widgets: [
        widget("leaderboard", "Authors by books", { measures: ["books"], dimensions: ["author"], limit: 10 }, [0, 0, 6, 6]),
        widget("treemap", "Publishers", { measures: ["books"], dimensions: ["publisher"] }, [6, 0, 6, 6]),
        widget("table", "Series", { measures: ["books", "avg_rating"], dimensions: ["series"] }, [0, 6, 12, 5]),
      ],
    },
    {
      ...base, id: "health", name: "Library Health", icon: "heart-pulse",
      widgets: [
        widget("kpi", "Without barcode", { measures: ["books"], filter: and(eq("has_barcode", false)) }, [0, 0, 4, 2]),
        widget("kpi", "Without cover", { measures: ["books"], filter: and(eq("has_cover", false)) }, [4, 0, 4, 2]),
        widget("insight", "What needs attention", {}, [0, 2, 12, 4]),
      ],
    },
  ]
}
