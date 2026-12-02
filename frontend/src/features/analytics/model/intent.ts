/**
 * Command-palette quick queries: "pages by decade", "analytics: books per month last 12 months", "top 10 authors".
 * A small intent parser over catalog keys and labels; it answers an explorer state or null (not a query).
 */
import type { AnalyticsCatalog, DatePreset, TimeGrain } from "@/lib/api/schemas/analytics"
import { defaultExplorerState, type ExplorerState } from "./explorer-state"

const MEASURE_WORDS: Record<string, string> = {
  spend: "spent",
  spending: "spent",
  money: "spent",
  cost: "spent",
  value: "live_value",
  worth: "live_value",
  rating: "avg_rating",
  ratings: "avg_rating",
  "average rating": "avg_rating",
  price: "avg_price",
  "average price": "avg_price",
  read: "books_read",
  finished: "books_read",
  "books read": "books_read",
  "pages read": "pages_read",
  unread: "unread_books",
  backlog: "unread_books",
  "completion rate": "completion_rate",
  length: "avg_pages",
  "average pages": "avg_pages",
}

const DIMENSION_WORDS: Record<string, string> = {
  decade: "published_decade",
  decades: "published_decade",
  "publication year": "published_year",
  "published year": "published_year",
  authors: "author",
  categories: "category",
  genre: "category",
  genres: "category",
  tags: "tag",
  shop: "shop",
  shops: "shop",
  store: "shop",
  languages: "language",
  publishers: "publisher",
  status: "read_status",
  ratings: "rating",
  length: "pages",
  "page count": "pages",
  weekday: "added_weekday",
  "day of week": "added_weekday",
}

const GRAINS: Record<string, TimeGrain> = { day: "day", daily: "day", week: "week", weekly: "week", month: "month", monthly: "month", quarter: "quarter", year: "year", yearly: "year", annually: "year" }
/** The date a time series of a measure is naturally about. */
const TIME_FIELD: Record<string, string> = { spent: "bought_at", avg_price: "bought_at", books_read: "finished_at", pages_read: "finished_at", completion_rate: "finished_at" }

const RANGES: [RegExp, DatePreset][] = [
  [/\blast (30|thirty) days?\b|\bpast month\b/, "last_30d"],
  [/\blast (90|ninety) days?\b|\blast quarter\b/, "last_90d"],
  [/\blast (12 months?|year)\b|\bpast year\b/, "last_12m"],
  [/\b(this year|ytd|year to date)\b/, "ytd"],
]

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/^(analytics|explore|show( me)?|chart|plot)\s*[:\-]?\s*/g, "")
    .replace(/[?!.]/g, "")
    .trim()

const singular = (w: string) => (w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)

function findKey(phrase: string, items: { key: string; label: string }[], synonyms: Record<string, string>): string | null {
  const p = phrase.trim()
  if (!p) return null
  if (synonyms[p]) return synonyms[p]
  const hit = items.find((i) => i.label.toLowerCase() === p || i.key === p.replace(/\s+/g, "_") || singular(i.label.toLowerCase()) === singular(p))
  return hit?.key ?? null
}

function findAll(part: string, items: { key: string; label: string }[], synonyms: Record<string, string>): string[] {
  const phrases = part.split(/\s*(?:,|\band\b|&)\s*/)
  return [...new Set(phrases.map((p) => findKey(p, items, synonyms)).filter((k): k is string => k !== null))]
}

function parseRange(text: string): { range: DatePreset | null; rest: string } {
  for (const [re, preset] of RANGES) if (re.test(text)) return { range: preset, rest: text.replace(re, "").trim() }
  return { range: null, rest: text }
}

function applyTimeDimension(state: ExplorerState, word: string): boolean {
  const grain = GRAINS[word]
  if (!grain) return false
  const field = TIME_FIELD[state.measures[0]] ?? "added_at"
  state.group = [field]
  state.dateField = field
  state.grain = grain
  return true
}

function topClause(text: string): { limit: number; subject: string } | null {
  const m = /^top (\d+)\s+(.+)$/.exec(text)
  return m ? { limit: Number(m[1]), subject: m[2] } : null
}

interface Parts {
  measures: string[]
  group: string[]
  /** Text after "by"/"per" that named no dimension (may be a time grain). */
  leftover: string | null
}

function splitParts(text: string, catalog: AnalyticsCatalog, top: ReturnType<typeof topClause>): Parts {
  const [left, right] = top ? ["books", top.subject] : text.split(/\s+(?:by|per|over|across|for each|grouped by)\s+/)
  // A bare word ("languages") means "books by that dimension" unless it is exactly a measure key ("pages").
  const exactMeasure = catalog.measures.some((m) => m.key === left.trim())
  const sole = !right && !exactMeasure ? findAll(left, catalog.dimensions, DIMENSION_WORDS) : []
  const measures = sole.length > 0 ? [] : findAll(left, catalog.measures, MEASURE_WORDS)
  const dims = right ? findAll(right, catalog.dimensions, DIMENSION_WORDS) : []
  const group = [...dims, ...sole].slice(0, 2)
  return { measures, group, leftover: right && group.length === 0 ? right.trim() : null }
}

function finish(state: ExplorerState, top: ReturnType<typeof topClause>, catalog: AnalyticsCatalog): ExplorerState {
  const next = { ...state }
  const timeField = TIME_FIELD[next.measures[0]]
  if (top) return { ...next, limit: top.limit, sort: { by: next.measures[0], dir: "desc" } }
  if (next.range && next.dateField === "added_at" && timeField) next.dateField = timeField
  const ordered = catalog.dimensions.find((d) => d.key === next.group[0])?.natural_order
  if (next.group.length > 0 && !ordered) next.limit = 15
  return next
}

/** Maps free text to an explorer state, or null when nothing in it names a measure or dimension. */
export function parseIntent(input: string, catalog: AnalyticsCatalog): ExplorerState | null {
  const { range, rest } = parseRange(normalize(input))
  const text = rest.replace(/\s+/g, " ")
  if (!text) return null
  const top = topClause(text)
  const parts = splitParts(text, catalog, top)
  const state: ExplorerState = { ...defaultExplorerState(), group: parts.group, range, limit: null, measures: parts.measures.length ? parts.measures : ["books"] }
  if (parts.leftover !== null && !applyTimeDimension(state, parts.leftover)) return null
  if (parts.measures.length === 0 && state.group.length === 0) return null
  return finish(state, top, catalog)
}
