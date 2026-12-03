/**
 * The queries the parity test (`engine-live-contract.test.ts`) runs through both engines: every widget of the
 * seeded dashboards (what the app really asks), every measure and dimension of the catalog, and the explorer's
 * building blocks (grains, ranges, comparison, sorting, limits, gap fill, filter operators, nested groups).
 */
import type { AnalyticsQuery } from "../../src/lib/api/schemas/analytics.ts"
import { seedDashboards } from "./content.ts"
import type { catalog } from "./engine.ts"

export type CorpusQuery = AnalyticsQuery
export interface CorpusEntry {
  name: string
  query: CorpusQuery
}

type Catalog = ReturnType<typeof catalog>
type Condition = { field: string; op: string; value?: unknown }
const TEMPORAL = ["added_at", "bought_at", "started_at", "finished_at"]
const GRAINS = ["day", "week", "month", "quarter", "year"] as const
const entries = (list: { name: string; query: unknown }[]) => list as CorpusEntry[]
const and = (...children: Condition[]) => ({ op: "and" as const, children })

function dashboardQueries(): CorpusEntry[] {
  return seedDashboards().flatMap((d) => d.widgets.flatMap((w) => (w.query ? [{ name: `dashboard ${d.name} / ${w.title || w.id}`, query: w.query }] : [])))
}

function catalogQueries(c: Catalog): CorpusEntry[] {
  return entries([
    ...c.measures.map((m) => ({ name: `measure ${m.key}`, query: { measures: [m.key] } })),
    ...c.measures.map((m) => ({ name: `measure ${m.key} by read_status`, query: { measures: [m.key], dimensions: ["read_status"] } })),
    ...c.dimensions.filter((d) => !TEMPORAL.includes(d.key)).map((d) => ({ name: `dimension ${d.key}`, query: { measures: ["books", "avg_rating"], dimensions: [d.key] } })),
  ])
}

function temporalQueries(): CorpusEntry[] {
  return entries(
    TEMPORAL.flatMap((field) => [
      ...GRAINS.map((grain) => ({ name: `${field} per ${grain}, all time`, query: { measures: ["books"], dimensions: [field], time_grain: grain } })),
      { name: `${field} per month, last_12m`, query: { measures: ["books", "spent"], dimensions: [field], time_grain: "month", date_range: "last_12m" } },
      { name: `${field} per week, last_90d`, query: { measures: ["books"], dimensions: [field], time_grain: "week", date_range: "last_90d" } },
      { name: `${field} per day, last_30d`, query: { measures: ["books"], dimensions: [field], time_grain: "day", date_range: "last_30d" } },
      { name: `${field} per quarter, ytd`, query: { measures: ["books"], dimensions: [field], time_grain: "quarter", date_range: "ytd" } },
      { name: `${field} per month, explicit window`, query: { measures: ["books"], dimensions: [field], time_grain: "month", date_range: { from: "2024-01-15", to: "2025-03-20" } } },
      { name: `${field} no gap fill`, query: { measures: ["books"], dimensions: [field], time_grain: "month", gap_fill: false } },
      { name: `books by date_field ${field}, last_12m`, query: { measures: ["books", "spent"], date_field: field, date_range: "last_12m" } },
    ]),
  )
}

function comparisonQueries(): CorpusEntry[] {
  return entries(
    ["previous_period", "previous_year"].flatMap((compare) => [
      { name: `compare ${compare}: totals last_90d`, query: { measures: ["books", "spent", "avg_rating"], date_range: "last_90d", compare } },
      { name: `compare ${compare}: by language last_12m`, query: { measures: ["books"], dimensions: ["language"], date_range: "last_12m", compare } },
      { name: `compare ${compare}: bought per month ytd`, query: { measures: ["books", "spent"], dimensions: ["bought_at"], time_grain: "month", date_range: "ytd", date_field: "bought_at", compare } },
    ]),
  )
}

function shapeQueries(): CorpusEntry[] {
  return entries([
    { name: "two dimensions", query: { measures: ["books"], dimensions: ["author", "read_status"] } },
    { name: "two dimensions, language x binding", query: { measures: ["books", "pages"], dimensions: ["language", "binding"] } },
    { name: "three dimensions", query: { measures: ["books"], dimensions: ["language", "binding", "read_status"] } },
    { name: "multi-value pair", query: { measures: ["books"], dimensions: ["tag", "category"] } },
    { name: "temporal x categorical", query: { measures: ["books"], dimensions: ["finished_at", "language"], time_grain: "year" } },
    { name: "sort ascending by measure", query: { measures: ["books", "pages"], dimensions: ["author"], sort: [{ by: "pages", dir: "asc" }] } },
    { name: "sort by dimension then measure", query: { measures: ["books"], dimensions: ["language", "binding"], sort: [{ by: "language", dir: "desc" }, { by: "books", dir: "desc" }] } },
    { name: "limit truncates", query: { measures: ["books"], dimensions: ["author"], limit: 3 } },
    { name: "sorted by measure skips gap fill", query: { measures: ["books"], dimensions: ["rating"], sort: [{ by: "books", dir: "desc" }] } },
    { name: "no gap fill on enums", query: { measures: ["books"], dimensions: ["rarity"], gap_fill: false } },
    { name: "filter only", query: { measures: ["books"], filter: and({ field: "language", op: "eq", value: "de" }) } },
  ])
}

function bucketQueries(): CorpusEntry[] {
  return entries([
    { name: "pages bucket size 100", query: { measures: ["books"], dimensions: ["pages"], bucket_overrides: { pages: { size: 100 } } } },
    { name: "pages bucket edges", query: { measures: ["books", "avg_rating"], dimensions: ["pages"], bucket_overrides: { pages: { edges: [100, 300, 600] } } } },
    { name: "price bucket size 20", query: { measures: ["books"], dimensions: ["price"], bucket_overrides: { price: { size: 20 } } } },
    { name: "price bucket edges", query: { measures: ["books", "spent"], dimensions: ["price"], bucket_overrides: { price: { edges: [10, 50] } } } },
    { name: "rating bucket size 1", query: { measures: ["books"], dimensions: ["rating"], bucket_overrides: { rating: { size: 1 } } } },
    { name: "auto-sized buckets follow the filter", query: { measures: ["books"], dimensions: ["price"], filter: and({ field: "language", op: "eq", value: "de" }) } },
    { name: "auto-sized buckets follow the date range", query: { measures: ["books"], dimensions: ["pages"], date_field: "bought_at", date_range: "last_90d" } },
    { name: "buckets compared with the previous period", query: { measures: ["books"], dimensions: ["pages"], date_field: "bought_at", date_range: "last_12m", compare: "previous_year" } },
    { name: "published year fills the gaps", query: { measures: ["books"], dimensions: ["published_year"], filter: and({ field: "published_year", op: "gte", value: 1980 }) } },
    { name: "published year too wide to fill", query: { measures: ["books"], dimensions: ["published_year"] } },
    { name: "weekday and month are always complete", query: { measures: ["books"], dimensions: ["finished_weekday", "finished_month"] } },
  ])
}

function windowQueries(): CorpusEntry[] {
  return entries([
    { name: "window only applies to the date_field dimension", query: { measures: ["books"], dimensions: ["finished_at"], time_grain: "month", date_field: "bought_at", date_range: "last_12m" } },
    { name: "temporal x two categorical", query: { measures: ["books"], dimensions: ["finished_at", "language", "read_status"], time_grain: "year" } },
    { name: "limit cuts a time series (no gap fill when truncated)", query: { measures: ["books"], dimensions: ["bought_at"], time_grain: "month", limit: 5 } },
    { name: "limit with sort by measure", query: { measures: ["books", "pages"], dimensions: ["author"], sort: [{ by: "pages", dir: "desc" }], limit: 4 } },
    { name: "limit above the group count still fills", query: { measures: ["books"], dimensions: ["finished_at"], time_grain: "quarter", limit: 50 } },
    { name: "compare with a dimension and a limit", query: { measures: ["books"], dimensions: ["language"], date_range: "last_12m", compare: "previous_period", limit: 1 } },
  ])
}

const BOOK_FILTERS: Record<string, unknown>[] = [
  { author: ["Frank Herbert"] },
  { author: ["Frank Herbert", "Neal Stephenson"] },
  { read_status: ["read", "reading"], rating_min: 4 },
  { tag: ["epic"], category: ["Science fiction"] },
  { signed: true },
  { first_edition: false, language: ["en"] },
  { pages_min: 300, pages_max: 600 },
  { year_min: 1980, year_max: 2000 },
  { price_min: 10, price_max: 30 },
  { q: "dune" },
  { rarity: ["rare", "legendary"], binding: ["paperback", "hardcover"], condition: ["good"] },
]

function bookFilterQueries(): CorpusEntry[] {
  return entries(BOOK_FILTERS.map((book_filters) => ({ name: `book_filters ${JSON.stringify(book_filters)}`, query: { measures: ["books", "pages"], dimensions: ["read_status"], book_filters } })))
}

const FILTERS: [string, string, unknown][] = [
  ["eq", "language", "en"], ["neq", "language", "en"], ["in", "language", ["en", "de"]], ["nin", "author", ["Frank Herbert"]],
  ["gt", "rating", 4], ["gte", "rating", 4.5], ["lt", "pages", 300], ["lte", "pages", 304], ["between", "published_year", [1980, 2000]],
  ["between", "bought_at", ["2025-01-01", "2026-12-31"]], ["contains", "title", "dune"], ["contains", "q", "science"], ["is_null", "series", null],
  ["not_null", "series", null], ["eq", "signed", true], ["eq", "first_edition", false], ["eq", "has_barcode", false], ["eq", "tag", "epic"],
  ["in", "tag", ["epic", "magic"]], ["eq", "read_status", "read"], ["gte", "price", 10], ["eq", "published_decade", 1980], ["is_null", "location", null],
  ["neq", "tag", "epic"], ["nin", "tag", ["epic", "desert"]], ["contains", "tag", "ep"], ["is_null", "tag", null], ["not_null", "category", null], ["contains", "author", "herb"],
  ["neq", "author", "Frank Herbert"], ["in", "read_status", ["read", "reading"]], ["nin", "read_status", ["unread"]], ["is_null", "binding", null], ["eq", "has_cover", false],
  ["between", "pages", [200, 400]], ["eq", "rating", 4.5], ["lt", "rating", 4], ["lte", "price", 9.9], ["between", "started_at", ["2025-01-01", "2030-01-01"]], ["gt", "finished_at", "2025-06-01"],
  ["eq", "bought_at", "2020-01-01"], ["is_null", "finished_at", null], ["not_null", "started_at", null], ["eq", "added_weekday", 1], ["in", "added_month", [1, 12]], ["contains", "summary", "x"],
  ["is_null", "summary", null], ["contains", "title", "%"], ["eq", "title", "Dune"], ["contains", "lent_to", "an"], ["gte", "series_index", 2], ["is_null", "series_index", null],
  ["contains", "publisher", "ACE"], ["in", "publisher", ["Ace", "Atlantic"]], ["neq", "publisher", "Ace"], ["nin", "language", ["en"]], ["eq", "language", "EN"], ["eq", "shop", "Online"], ["is_null", "shop", null],
]

function filterQueries(): CorpusEntry[] {
  const nested = { op: "or" as const, children: [{ field: "rarity", op: "in", value: ["rare", "very_rare", "legendary"] }, and({ field: "read_status", op: "eq", value: "read" }, { field: "rating", op: "gte", value: 5 })] }
  return entries([
    ...FILTERS.map(([op, field, value]) => ({ name: `filter ${field} ${op} ${JSON.stringify(value)}`, query: { measures: ["books", "avg_rating"], dimensions: ["read_status"], filter: and({ field, op, value }) } })),
    { name: "filter nested or/and", query: { measures: ["books"], dimensions: ["language"], filter: nested } },
    { name: "filter empty group", query: { measures: ["books"], filter: and() } },
  ])
}

/** Every query the parity test runs, named for the test report. */
export function corpus(c: Catalog): CorpusEntry[] {
  const all = [...dashboardQueries(), ...catalogQueries(c), ...temporalQueries(), ...comparisonQueries(), ...shapeQueries(), ...bucketQueries(), ...windowQueries(), ...bookFilterQueries(), ...filterQueries()]
  const seen = new Set<string>()
  return all.filter((e) => !seen.has(e.name) && seen.add(e.name))
}

/** Queries whose rows are drilled into: each row's drill filter must select the same books in both engines. */
export const DRILL_QUERIES = [
  "dimension author",
  "dimension pages",
  "dimension price",
  "dimension rating",
  "dimension published_decade",
  "dimension language",
  "dimension tag",
  "dimension has_cover",
  "dimension added_weekday",
  "two dimensions",
  "multi-value pair",
  "pages bucket edges",
  "finished_at per month, all time",
  "bought_at per quarter, ytd",
  "bought_at per year, all time",
  "temporal x categorical",
]

export interface ErrorCase {
  name: string
  query: unknown
}

/** Queries both engines must refuse: with the same `invalid_query` message and keys, or the same `validation_error` locations. */
export const ERROR_QUERIES: ErrorCase[] = [
  { name: "unknown measure with a hint", query: { measures: ["bookz"] } },
  { name: "unknown dimension with a hint", query: { measures: ["books"], dimensions: ["lang"] } },
  { name: "unknown measure and dimension together", query: { measures: ["bookz", "pagez"], dimensions: ["zzz"] } },
  { name: "duplicate dimension", query: { measures: ["books"], dimensions: ["language", "language"] } },
  { name: "duplicate measure", query: { measures: ["books", "books"] } },
  { name: "key that is both measure and dimension", query: { measures: ["books", "pages"], dimensions: ["pages"] } },
  { name: "compare without a range", query: { measures: ["books"], compare: "previous_year" } },
  { name: "compare over all time", query: { measures: ["books"], date_range: "all", compare: "previous_period" } },
  { name: "sort by a key outside the query", query: { measures: ["books"], dimensions: ["language"], sort: [{ by: "nope" }] } },
  { name: "date_field that is not temporal", query: { measures: ["books"], date_field: "language" } },
  { name: "unknown date_field", query: { measures: ["books"], date_field: "nope" } },
  { name: "four dimensions", query: { measures: ["books"], dimensions: ["language", "binding", "read_status", "rarity"] } },
  { name: "no measures", query: { measures: [] } },
  { name: "unknown filter field", query: { measures: ["books"], filter: { op: "and", children: [{ field: "zzz", op: "eq", value: 1 }] } } },
  { name: "operator that does not fit the field", query: { measures: ["books"], filter: { op: "and", children: [{ field: "language", op: "gt", value: "en" }] } } },
  { name: "enum value outside the values", query: { measures: ["books"], filter: { op: "and", children: [{ field: "read_status", op: "eq", value: "nope" }] } } },
  { name: "text where a number is expected", query: { measures: ["books"], filter: { op: "and", children: [{ field: "rating", op: "eq", value: "abc" }] } } },
  { name: "scalar where a list is expected", query: { measures: ["books"], filter: { op: "and", children: [{ field: "language", op: "in", value: "en" }] } } },
  { name: "between with three values", query: { measures: ["books"], filter: { op: "and", children: [{ field: "pages", op: "between", value: [1, 2, 3] }] } } },
  { name: "bad ISO date", query: { measures: ["books"], filter: { op: "and", children: [{ field: "bought_at", op: "gte", value: "yesterday" }] } } },
  { name: "bool field with a string", query: { measures: ["books"], filter: { op: "and", children: [{ field: "signed", op: "eq", value: "yes" }] } } },
  { name: "unknown field inside book_filters bridge", query: { measures: ["books"], book_filters: { rating_min: "x" } } },
  { name: "bucket override on a text dimension", query: { measures: ["books"], dimensions: ["language"], bucket_overrides: { language: { size: 5 } } } },
  { name: "bucket override for a dimension not in the query", query: { measures: ["books"], dimensions: ["language"], bucket_overrides: { pages: { size: 5 } } } },
  { name: "bucket size of zero", query: { measures: ["books"], dimensions: ["pages"], bucket_overrides: { pages: { size: 0 } } } },
  { name: "a single bucket edge", query: { measures: ["books"], dimensions: ["pages"], bucket_overrides: { pages: { edges: [5] } } } },
  { name: "limit of zero", query: { measures: ["books"], limit: 0 } },
  { name: "unknown time grain", query: { measures: ["books"], time_grain: "decade" } },
]
