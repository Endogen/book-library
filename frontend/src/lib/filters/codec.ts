/**
 * The ONE place that maps book filters <-> URL search params <-> /books API query.
 * Used by the collection page and any page that must filter the same way (analytics drill-down).
 */
import type { QueryParams } from "@/lib/api/client"
import { BINDINGS, CONDITIONS, RARITIES, READ_STATUSES } from "@/lib/api/schemas/common"

export const MULTI_FIELDS = {
  author: null,
  tag: null,
  category: null,
  rarity: RARITIES,
  condition: CONDITIONS,
  read_status: READ_STATUSES,
  binding: BINDINGS,
  language: null,
} as const satisfies Record<string, readonly string[] | null>

export const FLAG_FIELDS = ["has_file", "signed", "first_edition", "on_loan"] as const
export const NUMBER_FIELDS = ["rating_min", "pages_min", "pages_max", "year_min", "year_max", "price_min", "price_max"] as const

export const SORT_KEYS = ["title", "author", "added", "published", "rating", "pages", "price", "rarity"] as const
export type SortKey = (typeof SORT_KEYS)[number]
export type Sort = SortKey | `-${SortKey}`
export const DEFAULT_SORT: Sort = "-added"

export type MultiField = keyof typeof MULTI_FIELDS
export type FlagField = (typeof FLAG_FIELDS)[number]
export type NumberField = (typeof NUMBER_FIELDS)[number]

export type BookFilters = { q?: string; sort?: Sort } & { [K in MultiField]: string[] } & { [K in FlagField]?: true } & {
  [K in NumberField]?: number
}

/** The backend rejects a longer `q` (422). */
const MAX_QUERY_LENGTH = 200

const MULTI_KEYS = Object.keys(MULTI_FIELDS) as MultiField[]

/** Every URL key owned by the filter codec (everything else — view, book — is left alone). */
export const FILTER_KEYS: readonly string[] = ["q", ...MULTI_KEYS, ...FLAG_FIELDS, ...NUMBER_FIELDS, "sort"]

export function emptyFilters(): BookFilters {
  return { author: [], tag: [], category: [], rarity: [], condition: [], read_status: [], binding: [], language: [] }
}

type Source = URLSearchParams | Record<string, string | string[] | undefined>

function readAll(source: Source, key: string): string[] {
  if (source instanceof URLSearchParams) return source.getAll(key)
  const v = source[key]
  return v === undefined ? [] : Array.isArray(v) ? v : [v]
}

const readOne = (source: Source, key: string): string | undefined => readAll(source, key)[0]

function clean(values: string[], allowed: readonly string[] | null): string[] {
  const trimmed = values.map((v) => v.trim()).filter(Boolean)
  const valid = allowed ? trimmed.filter((v) => allowed.includes(v)) : trimmed
  return [...new Set(valid)]
}

/** What the backend accepts per number filter (`schemas/book_filters.py`): anything else is a 422 for the whole list. */
const NUMBER_RULES: Record<NumberField, { min: number; max: number; integer: boolean }> = {
  rating_min: { min: 0, max: 5, integer: false },
  pages_min: { min: 0, max: Number.MAX_SAFE_INTEGER, integer: true },
  pages_max: { min: 0, max: Number.MAX_SAFE_INTEGER, integer: true },
  year_min: { min: 0, max: 9999, integer: true },
  year_max: { min: 0, max: 9999, integer: true },
  price_min: { min: 0, max: Number.MAX_VALUE, integer: false },
  price_max: { min: 0, max: Number.MAX_VALUE, integer: false },
}

/** A hand-edited URL (`?pages_min=-3`, `?year_min=1.5`) is ignored instead of making the list request fail. */
function parseNumber(raw: string | undefined, key: NumberField): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined
  const n = Number(raw)
  const { min, max, integer } = NUMBER_RULES[key]
  return Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n)) ? n : undefined
}

export function isSort(value: string | undefined): value is Sort {
  if (!value) return false
  return (SORT_KEYS as readonly string[]).includes(value.replace(/^-/, ""))
}

function assignScalars(filters: BookFilters, source: Source) {
  for (const key of FLAG_FIELDS) {
    const raw = readOne(source, key)
    if (raw === "true" || raw === "1") filters[key] = true
  }
  for (const key of NUMBER_FIELDS) {
    const n = parseNumber(readOne(source, key), key)
    if (n !== undefined) filters[key] = n
  }
}

export function parseFilters(source: Source): BookFilters {
  const filters = emptyFilters()
  const q = readOne(source, "q")?.trim().slice(0, MAX_QUERY_LENGTH)
  if (q) filters.q = q
  for (const key of MULTI_KEYS) filters[key] = clean(readAll(source, key), MULTI_FIELDS[key])
  assignScalars(filters, source)
  const sort = readOne(source, "sort")
  if (isSort(sort)) filters.sort = sort
  return filters
}

function appendScalars(out: URLSearchParams, filters: BookFilters) {
  for (const key of FLAG_FIELDS) if (filters[key]) out.set(key, "true")
  for (const key of NUMBER_FIELDS) {
    const v = filters[key]
    if (v !== undefined) out.set(key, String(v))
  }
}

/** Stable key order, empty values and the default sort omitted. */
export function serializeFilters(filters: BookFilters): URLSearchParams {
  const out = new URLSearchParams()
  if (filters.q?.trim()) out.set("q", filters.q.trim())
  for (const key of MULTI_KEYS) for (const v of filters[key]) out.append(key, v)
  appendScalars(out, filters)
  if (filters.sort && filters.sort !== DEFAULT_SORT) out.set("sort", filters.sort)
  return out
}

/** New search params = `current` with all filter keys replaced by `filters`. */
export function applyFilters(current: URLSearchParams, filters: BookFilters): URLSearchParams {
  const next = new URLSearchParams()
  for (const [k, v] of current) if (!FILTER_KEYS.includes(k)) next.append(k, v)
  for (const [k, v] of serializeFilters(filters)) next.append(k, v)
  return next
}

export interface Paging {
  limit: number
  offset: number
}

/** Adds `value` under `key` unless it is empty (empty list, undefined, false, ""). */
function put(query: QueryParams, key: string, value: QueryParams[string] | readonly string[]) {
  const empty = value === undefined || value === false || value === "" || (Array.isArray(value) && value.length === 0)
  if (!empty) query[key] = value as QueryParams[string]
}

/** Filters and sort without paging: `GET /books/ids` (every match), and the base of `toApiQuery`. */
export function toSortedFilterQuery(filters: BookFilters): QueryParams {
  const query: QueryParams = {}
  put(query, "q", filters.q)
  for (const key of MULTI_KEYS) put(query, key, filters[key])
  for (const key of FLAG_FIELDS) put(query, key, filters[key])
  for (const key of NUMBER_FIELDS) put(query, key, filters[key])
  query.sort = filters.sort ?? DEFAULT_SORT
  return query
}

/** Query for `GET /books` (and the analytics drill-down, which shares the contract). */
export function toApiQuery(filters: BookFilters, paging: Paging): QueryParams {
  return { ...toSortedFilterQuery(filters), limit: paging.limit, offset: paging.offset }
}

export interface FilterChip {
  /** Field key; `value` is set for multi-value fields. */
  key: "q" | MultiField | FlagField | NumberField
  value?: string
  label: string
}

const NUMBER_LABELS: Record<NumberField, string> = {
  rating_min: "Rating ≥",
  pages_min: "Pages ≥",
  pages_max: "Pages ≤",
  year_min: "Year ≥",
  year_max: "Year ≤",
  price_min: "Price ≥",
  price_max: "Price ≤",
}
const FLAG_LABELS: Record<FlagField, string> = { has_file: "Has digital copy", signed: "Signed", first_edition: "First edition", on_loan: "On loan" }
const MULTI_LABELS: Record<MultiField, string> = {
  author: "Author",
  tag: "Tag",
  category: "Category",
  rarity: "Rarity",
  condition: "Condition",
  read_status: "Status",
  binding: "Binding",
  language: "Language",
}

export function humanize(value: string): string {
  const spaced = value.replace(/_/g, " ")
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

const ENUM_FIELDS: readonly MultiField[] = ["rarity", "condition", "read_status", "binding"]

function multiChips(filters: BookFilters): FilterChip[] {
  return MULTI_KEYS.flatMap((key) =>
    filters[key].map((value) => ({
      key,
      value,
      label: `${MULTI_LABELS[key]}: ${ENUM_FIELDS.includes(key) ? humanize(value) : value}`,
    })),
  )
}

function scalarChips(filters: BookFilters): FilterChip[] {
  const numbers = NUMBER_FIELDS.filter((k) => filters[k] !== undefined).map((key) => ({ key, label: `${NUMBER_LABELS[key]} ${filters[key]}` }))
  const flags = FLAG_FIELDS.filter((k) => filters[k]).map((key) => ({ key, label: FLAG_LABELS[key] }))
  return [...numbers, ...flags]
}

export function activeChips(filters: BookFilters): FilterChip[] {
  const text: FilterChip[] = filters.q ? [{ key: "q", label: `“${filters.q}”` }] : []
  return [...text, ...multiChips(filters), ...scalarChips(filters)]
}

export const countActive = (filters: BookFilters): number => activeChips(filters).length

function isMulti(key: FilterChip["key"]): key is MultiField {
  return key in MULTI_FIELDS
}

export function removeChip(filters: BookFilters, chip: FilterChip): BookFilters {
  const next: BookFilters = { ...filters }
  if (chip.key === "q") delete next.q
  else if (isMulti(chip.key)) next[chip.key] = filters[chip.key].filter((v) => v !== chip.value)
  else delete next[chip.key]
  return next
}

/** The backend answers a visitor who filters or sorts by these with 403 `owner_only` (the result would reveal what is hidden). */
const OWNER_ONLY_FILTERS = ["has_file", "on_loan", "price_min", "price_max"] as const
const OWNER_ONLY_SORT = /^-?price$/

/** The filters as a visitor may use them. */
export function forVisitor(filters: BookFilters): BookFilters {
  const next = { ...filters }
  for (const key of OWNER_ONLY_FILTERS) delete next[key]
  if (next.sort && OWNER_ONLY_SORT.test(next.sort)) delete next.sort
  return next
}

export const SORT_OPTIONS: { value: Sort; label: string }[] = [
  { value: "-added", label: "Recently added" },
  { value: "added", label: "Oldest added" },
  { value: "title", label: "Title A–Z" },
  { value: "-title", label: "Title Z–A" },
  { value: "author", label: "Author A–Z" },
  { value: "-author", label: "Author Z–A" },
  { value: "-rating", label: "Highest rated" },
  { value: "-published", label: "Newest published" },
  { value: "published", label: "Oldest published" },
  { value: "-pages", label: "Longest" },
  { value: "pages", label: "Shortest" },
  { value: "-price", label: "Most valuable" },
  { value: "-rarity", label: "Rarest" },
]

export function sortOptionsFor(authenticated: boolean): typeof SORT_OPTIONS {
  return authenticated ? SORT_OPTIONS : SORT_OPTIONS.filter((o) => !OWNER_ONLY_SORT.test(o.value))
}
