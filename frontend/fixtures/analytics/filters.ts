/** FilterGroup evaluation over fixture books (mirrors `services/analytics/filters.py` semantics). */
import type { Book } from "../../src/lib/api/schemas"
import { isGroup, type FilterCondition, type FilterGroup, type FilterNode } from "../../src/lib/api/schemas/analytics.ts"
import { DIM, EXTRA_FIELD_DEFS, type Raw } from "./semantic.ts"

export const filterFieldKeys = (): string[] => [...DIM.keys(), ...Object.keys(EXTRA_FIELD_DEFS)].sort()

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

/** Every `{field}` mentioned in a filter tree with its JSON path (for validation errors). */
export function filterFields(node: FilterNode, path: (string | number)[] = ["filter"]): { field: string; loc: (string | number)[] }[] {
  if (!isGroup(node)) return [{ field: node.field, loc: [...path, "field"] }]
  return node.children.flatMap((c, i) => filterFields(c, [...path, "children", i]))
}
