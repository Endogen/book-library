/**
 * Validation of an analytics query against the catalog, with the backend's agent-friendly 422s (the valid keys listed,
 * a "did you mean" hint). A port of `services/analytics/validation.py`, `issues.py`, `kinds.py` and the operand
 * rules of `filters.py`; `engine-live-contract.test.ts` compares the messages with the real backend.
 */
import type { AnalyticsQuery, FilterGroup, FilterNode } from "../../src/lib/api/schemas/analytics.ts"
import catalogSnapshot from "./snapshots/catalog.json" with { type: "json" }
import { bookFiltersToGroup } from "./filters.ts"

export interface QueryProblem {
  loc: (string | number)[]
  message: string
  type: "catalog"
  valid?: string[]
  suggestion?: string
}

/** A 422-worthy problem with a query. (No parameter properties: Node strips types, it does not transform them.) */
export class QueryError extends Error {
  details: { errors: QueryProblem[] }
  constructor(message: string, errors: QueryProblem[] = []) {
    super(message)
    this.details = { errors }
  }
}

const MEASURES = new Set(catalogSnapshot.measures.map((m) => m.key))
const DIMENSIONS = new Set(catalogSnapshot.dimensions.map((d) => d.key))
const TEMPORAL = catalogSnapshot.dimensions.filter((d) => d.type === "temporal").map((d) => d.key)
const BUCKETABLE = ["rating", "pages", "price"]
interface FieldMeta {
  key: string
  value_kind: string
  filter_ops: string[]
  values?: string[] | null
}
const FIELDS = new Map<string, FieldMeta>([...catalogSnapshot.fields, ...catalogSnapshot.dimensions].map((f) => [f.key, f as FieldMeta]))
const SAMPLE_LIMIT = 40
const MAX_FILTER_DEPTH = 6
const MAX_FILTER_NODES = 100
const MAX_LIST_VALUES = 500

/* ------------------------------------------------------------- did you mean */

/** difflib's `SequenceMatcher.ratio()`: twice the characters in the recursively longest common blocks over both lengths. */
function matched(a: string, b: string): number {
  if (!a || !b) return 0
  let best = { i: 0, j: 0, size: 0 }
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      let k = 0
      while (i + k < a.length && j + k < b.length && a[i + k] === b[j + k]) k++
      if (k > best.size) best = { i, j, size: k }
    }
  }
  if (best.size === 0) return 0
  return best.size + matched(a.slice(0, best.i), b.slice(0, best.j)) + matched(a.slice(best.i + best.size), b.slice(best.j + best.size))
}
const ratio = (a: string, b: string) => (2 * matched(a, b)) / (a.length + b.length)

/** `difflib.get_close_matches(word, options, n=1, cutoff=0.6)`: the best ratio, the later name on a tie. */
function closeMatch(word: string, options: string[]): string | undefined {
  const scored = options.map((o) => ({ o, score: ratio(o, word) })).filter((s) => s.score >= 0.6)
  scored.sort((x, y) => y.score - x.score || (x.o < y.o ? 1 : -1))
  return scored[0]?.o
}

const sorted = (xs: Iterable<string>) => [...xs].sort()

function unknownKey(kind: string, key: string, valid: Iterable<string>, loc: (string | number)[]): QueryProblem {
  const options = sorted(valid)
  const close = closeMatch(key, options)
  const shown = options.slice(0, SAMPLE_LIMIT).join(", ") + (options.length > SAMPLE_LIMIT ? " ..." : "")
  const message = `unknown ${kind} '${key}'${close ? `; did you mean '${close}'?` : ""} valid ${kind}s: ${shown}`
  return { loc, type: "catalog", message, valid: options, ...(close ? { suggestion: close } : {}) }
}

const problem = (loc: (string | number)[], message: string, valid?: string[]): QueryProblem => ({ loc, type: "catalog", message, ...(valid ? { valid: sorted(valid) } : {}) })

/* ------------------------------------------------------------------ operands */

/** Python's `repr` of a JSON value, as the backend writes it into messages. */
function pyRepr(value: unknown): string {
  if (typeof value === "string") return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`
  if (value === null || value === undefined) return "None"
  if (typeof value === "boolean") return value ? "True" : "False"
  if (Array.isArray(value)) return `[${value.map(pyRepr).join(", ")}]`
  return String(value)
}

class OperandError extends Error {}

const text = (value: unknown): string => {
  if (typeof value !== "string") throw new OperandError(`expected a string, got ${pyRepr(value)}`)
  return value
}
const number = (value: unknown): number => {
  const parsed = typeof value === "string" ? Number(value.trim()) : value
  if (typeof value === "boolean" || (typeof value !== "number" && typeof value !== "string") || typeof parsed !== "number" || Number.isNaN(parsed) || (typeof value === "string" && value.trim() === "")) throw new OperandError(`expected a number, got ${pyRepr(value)}`)
  if (!Number.isFinite(parsed)) throw new OperandError(`expected a finite number, got ${pyRepr(value)}`)
  return parsed
}
const date = (value: unknown): string => {
  const s = text(value)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) throw new OperandError(`expected an ISO date YYYY-MM-DD, got ${pyRepr(value)}`)
  return s
}
const bool = (value: unknown): boolean => {
  if (typeof value !== "boolean") throw new OperandError(`expected true or false, got ${pyRepr(value)}`)
  return value
}
const uuid = (value: unknown): string => {
  const s = text(value)
  if (!/^(urn:uuid:)?\{?[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}?$/i.test(s)) throw new OperandError(`expected a UUID, got ${pyRepr(value)}`)
  return s
}
const COERCE: Record<string, (value: unknown) => unknown> = { text, array: text, enum: text, number, integer: number, date, bool, uuid }

function coerceOne(field: FieldMeta, value: unknown): unknown {
  const coerced = COERCE[field.value_kind](value)
  if (!field.values) return coerced
  if (!field.values.includes(String(coerced).toLowerCase())) throw new OperandError(`'${coerced}' is not a valid value for '${field.key}'; valid: ${field.values.join(", ")}`)
  return coerced
}

function checkOperand(field: FieldMeta, op: string, value: unknown): void {
  if (op === "is_null" || op === "not_null") return
  if (!["in", "nin", "between"].includes(op)) return void coerceOne(field, value)
  if (!Array.isArray(value)) throw new OperandError(`operator '${op}' needs a list value`)
  if (op === "between" && value.length !== 2) throw new OperandError("operator 'between' needs exactly two values: [low, high]")
  if (value.length === 0 || value.length > MAX_LIST_VALUES) throw new OperandError(`operator '${op}' needs 1-${MAX_LIST_VALUES} values`)
  value.forEach((item) => coerceOne(field, item))
}

/* ------------------------------------------------------------------- filters */

type Rule = Extract<FilterNode, { field: string }>
const isGroup = (node: FilterNode): node is FilterGroup => "children" in node

function checkRule(rule: Rule, loc: (string | number)[]): QueryProblem[] {
  const field = FIELDS.get(rule.field)
  if (!field) return [unknownKey("field", rule.field, FIELDS.keys(), [...loc, "field"])]
  if (!field.filter_ops.includes(rule.op)) {
    return [problem([...loc, "op"], `operator '${rule.op}' is not valid for ${field.value_kind} field '${field.key}'; valid operators: ${sorted(field.filter_ops).join(", ")}`, field.filter_ops)]
  }
  try {
    checkOperand(field, rule.op, rule.value)
    return []
  } catch (e) {
    if (e instanceof OperandError) return [problem([...loc, "value"], e.message)]
    throw e
  }
}

/** Every rule of a tree with its path, depth-first like the backend's walker; a tree too deep or too big is reported once each. */
function checkFilter(group: FilterGroup, root: string): QueryProblem[] {
  const issues: QueryProblem[] = []
  let nodes = 0
  const walk = (node: FilterNode, loc: (string | number)[], depth: number) => {
    nodes++
    if (depth > MAX_FILTER_DEPTH) return void issues.push(problem(loc, `filter nested deeper than ${MAX_FILTER_DEPTH} levels`))
    if (!isGroup(node)) return void issues.push(...checkRule(node, loc))
    node.children.forEach((child, i) => walk(child, [...loc, "children", i], depth + 1))
  }
  walk(group, [root], 0)
  if (nodes > MAX_FILTER_NODES) issues.push(problem([root], `filter has more than ${MAX_FILTER_NODES} nodes`))
  return issues
}

/* --------------------------------------------------------------------- query */

function checkKeys(kind: string, keys: string[], registry: Set<string>, path: string): QueryProblem[] {
  return keys.flatMap((key, i) => {
    if (!registry.has(key)) return [unknownKey(kind, key, registry, [path, i])]
    return keys.indexOf(key) === i ? [] : [problem([path, i], `duplicate ${kind} '${key}'`)]
  })
}

function checkDate(query: AnalyticsQuery): QueryProblem[] {
  const issues: QueryProblem[] = []
  const field = query.date_field ?? "added_at"
  if (!TEMPORAL.includes(field)) issues.push(unknownKey("date field", field, TEMPORAL, ["date_field"]))
  if (query.compare && (!query.date_range || query.date_range === "all")) {
    issues.push(problem(["compare"], "'compare' needs a date_range other than 'all' (e.g. last_30d, last_12m, ytd or {from,to}) to know which period to compare with"))
  }
  return issues
}

function checkSort(query: AnalyticsQuery): QueryProblem[] {
  const selected = [...(query.dimensions ?? []), ...(query.measures ?? [])]
  return (query.sort ?? []).flatMap((s, i) => (selected.includes(s.by) ? [] : [problem(["sort", i, "by"], `cannot sort by '${s.by}': it is not in this query's measures/dimensions; sortable keys: ${selected.join(", ")}`, selected)]))
}

function checkBuckets(query: AnalyticsQuery): QueryProblem[] {
  return Object.keys(query.bucket_overrides ?? {}).flatMap((key) => {
    if (!BUCKETABLE.includes(key)) return [unknownKey("bucketable dimension", key, BUCKETABLE, ["bucket_overrides", key])]
    return (query.dimensions ?? []).includes(key) ? [] : [problem(["bucket_overrides", key], `bucket_overrides for '${key}' but it is not in dimensions`)]
  })
}

export function queryProblems(query: AnalyticsQuery): QueryProblem[] {
  const measures = query.measures ?? []
  const dimensions = query.dimensions ?? []
  const shared = sorted(measures.filter((m) => dimensions.includes(m)))
  return [
    ...checkKeys("measure", measures, MEASURES, "measures"),
    ...checkKeys("dimension", dimensions, DIMENSIONS, "dimensions"),
    ...shared.map((key) => problem(["dimensions"], `'${key}' is both a measure and a dimension; result columns are keyed by name, so a query may use it only once`)),
    ...checkFilter(query.filter ?? { op: "and", children: [] }, "filter"),
    ...(query.book_filters ? checkFilter(bookFiltersToGroup(query.book_filters), "book_filters") : []),
    ...checkDate(query),
    ...checkSort(query),
    ...checkBuckets(query),
  ]
}

export function validate(query: AnalyticsQuery): void {
  const errors = queryProblems(query)
  if (errors.length === 0) return
  const more = errors.length > 1 ? ` (+${errors.length - 1} more problem${errors.length > 2 ? "s" : ""})` : ""
  throw new QueryError(`Invalid analytics query: ${errors[0].message}${more}`, errors)
}
