/** FilterGroup evaluation over fixture books (mirrors `services/analytics/filters.py` semantics). */
import type { Book } from "../../src/lib/api/schemas"
import { isGroup, type FilterCondition, type FilterGroup, type FilterNode } from "../../src/lib/api/schemas/analytics.ts"
import { DIM, EXTRA_FIELD_DEFS, type Raw } from "./semantic.ts"

export function fieldValues(book: Book, field: string): Raw[] | null {
  const raw = DIM.get(field)?.raw ?? EXTRA_FIELD_DEFS[field]
  return raw ? raw(book) : null
}

const same = (a: Raw, b: unknown) => a === b || (a !== null && b !== null && b !== undefined && String(a) === String(b))
const order = (a: Raw, b: unknown): number => {
  if (typeof a === "number" || typeof b === "number") return Number(a) - Number(b)
  const [x, y] = [String(a), String(b)]
  return x < y ? -1 : x > y ? 1 : 0
}
const present = (vs: Raw[]) => vs.filter((v) => v !== null && v !== "")
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value])
const anyOf = (vs: Raw[], test: (v: Raw) => boolean) => present(vs).some(test)

type OpTest = (values: Raw[], value: unknown) => boolean

const OPS: Record<FilterCondition["op"], OpTest> = {
  eq: (vs, value) => anyOf(vs, (v) => same(v, value)),
  neq: (vs, value) => !anyOf(vs, (v) => same(v, value)),
  in: (vs, value) => anyOf(vs, (v) => list(value).some((w) => same(v, w))),
  nin: (vs, value) => !anyOf(vs, (v) => list(value).some((w) => same(v, w))),
  gt: (vs, value) => anyOf(vs, (v) => order(v, value) > 0),
  gte: (vs, value) => anyOf(vs, (v) => order(v, value) >= 0),
  lt: (vs, value) => anyOf(vs, (v) => order(v, value) < 0),
  lte: (vs, value) => anyOf(vs, (v) => order(v, value) <= 0),
  between: (vs, value) => anyOf(vs, (v) => order(v, list(value)[0]) >= 0 && order(v, list(value)[1]) <= 0),
  contains: (vs, value) => anyOf(vs, (v) => String(v).toLowerCase().includes(String(value).toLowerCase())),
  is_null: (vs) => present(vs).length === 0,
  not_null: (vs) => present(vs).length > 0,
}

function matches(book: Book, node: FilterNode): boolean {
  if (!isGroup(node)) return OPS[node.op](fieldValues(book, node.field) ?? [], node.value)
  if (node.children.length === 0) return true
  const test = (n: FilterNode) => matches(book, n)
  return node.op === "and" ? node.children.every(test) : node.children.some(test)
}

export const filterBooks = (books: Book[], group: FilterGroup): Book[] => books.filter((b) => matches(b, group))

const ALL_OF = ["author", "tag", "category"] as const
const ANY_OF = ["rarity", "condition", "read_status", "binding", "language"] as const
const FLAGS = ["has_file", "signed", "first_edition", "on_loan"] as const
const BOUNDS: Record<string, [string, FilterCondition["op"]]> = {
  rating_min: ["rating", "gte"],
  pages_min: ["pages", "gte"],
  pages_max: ["pages", "lte"],
  year_min: ["published_year", "gte"],
  year_max: ["published_year", "lte"],
  price_min: ["price", "gte"],
  price_max: ["price", "lte"],
}

const rule = (field: string, op: FilterCondition["op"], value?: unknown): FilterCondition => ({ field, op, value })

/** The `GET /books` parameters of a query's `book_filters` as an AND group (the backend's `filters.from_book_filters`). */
export function bookFiltersToGroup(filters: unknown): FilterGroup {
  const f = (filters ?? {}) as Record<string, unknown>
  const list = (name: string) => (Array.isArray(f[name]) ? (f[name] as unknown[]) : [])
  const given = (name: string) => f[name] !== undefined && f[name] !== null
  const children: FilterCondition[] = [
    ...ALL_OF.flatMap((name) => list(name).map((v) => rule(name, "eq", v))),
    ...ANY_OF.flatMap((name) => (list(name).length ? [rule(name, "in", list(name))] : [])),
    ...FLAGS.filter(given).map((name) => rule(name, "eq", f[name])),
    ...Object.entries(BOUNDS).filter(([name]) => given(name)).map(([name, [field, op]]) => rule(field, op, Number(f[name]))),
    ...(f.q ? [rule("q", "contains", f.q)] : []),
  ]
  return { op: "and", children }
}

/** The query's filter AND its `book_filters`, empty parts dropped. */
export function scopeOf(filter: FilterGroup | undefined, bookFilters: unknown): FilterGroup {
  const parts = [filter, bookFiltersToGroup(bookFilters)].filter((g): g is FilterGroup => g !== undefined && g.children.length > 0)
  return { op: "and", children: parts }
}
