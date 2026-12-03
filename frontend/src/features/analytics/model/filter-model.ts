/**
 * Model of the nested rule builder: catalog fields + operators, immutable tree edits, and the sentence a chip shows.
 * The tree IS the wire `FilterGroup`, so what the builder edits is exactly what the engine (and an MCP agent) receives.
 */
import { isGroup, type AnalyticsCatalog, type DimensionType, type FilterCondition, type FilterGroup, type FilterNode, type FilterOp } from "@/lib/api/schemas/analytics"
import { formatDimensionLabel } from "./format"

export type FieldKind = "text" | "enum" | "number" | "integer" | "date" | "bool" | "uuid" | "array"
export type NodePath = readonly number[]

export interface FieldMeta {
  key: string
  label: string
  description: string
  kind: FieldKind
  ops: FilterOp[]
  /** Fixed vocabulary (enums). */
  values: string[] | null
  /** Can be used in group-by (a dimension), as opposed to filter-only fields. */
  groupable: boolean
  type?: DimensionType
}

const KINDS: readonly FieldKind[] = ["text", "enum", "number", "integer", "date", "bool", "uuid", "array"]
const kindOf = (value: string): FieldKind => (KINDS.includes(value as FieldKind) ? (value as FieldKind) : "text")

export function buildFieldIndex(catalog: AnalyticsCatalog): Map<string, FieldMeta> {
  const out = new Map<string, FieldMeta>()
  for (const f of catalog.fields) {
    out.set(f.key, { key: f.key, label: f.label, description: f.description, kind: kindOf(f.value_kind), ops: f.filter_ops as FilterOp[], values: f.values ?? null, groupable: false })
  }
  for (const d of catalog.dimensions) {
    out.set(d.key, { key: d.key, label: d.label, description: d.description, kind: kindOf(d.value_kind), ops: d.filter_ops as FilterOp[], values: d.values ?? null, groupable: true, type: d.type })
  }
  return out
}

/** Operators of a field, in the order the picker shows them. */
const OP_ORDER: FilterOp[] = ["eq", "neq", "in", "nin", "gt", "gte", "lt", "lte", "between", "contains", "is_null", "not_null"]
export const opsFor = (field: FieldMeta): FilterOp[] => OP_ORDER.filter((op) => field.ops.includes(op))

export const OP_LABELS: Record<FilterOp, string> = {
  eq: "is",
  neq: "is not",
  in: "is any of",
  nin: "is none of",
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
  between: "between",
  contains: "contains",
  is_null: "is empty",
  not_null: "is not empty",
}

export type Arity = "none" | "one" | "many" | "range"
export function valueArity(op: FilterOp): Arity {
  if (op === "is_null" || op === "not_null") return "none"
  if (op === "in" || op === "nin") return "many"
  return op === "between" ? "range" : "one"
}

const isNumeric = (kind: FieldKind) => kind === "number" || kind === "integer"

/** The operator a new rule on this field starts with. */
function defaultOp(field: FieldMeta): FilterOp {
  if (field.kind === "bool") return "eq"
  if (field.kind === "array" || field.kind === "enum") return field.ops.includes("in") ? "in" : "eq"
  if (field.kind === "date") return "between"
  if (isNumeric(field.kind)) return field.ops.includes("gte") ? "gte" : "eq"
  return field.ops.includes("contains") ? "contains" : "eq"
}

const emptyValue = (field: FieldMeta, op: FilterOp): unknown => {
  const arity = valueArity(op)
  if (arity === "none") return null
  if (arity === "many") return []
  if (arity === "range") return [null, null]
  if (field.kind === "bool") return true
  return field.kind === "text" ? "" : null
}

export function defaultCondition(field: FieldMeta): FilterCondition {
  const op = defaultOp(field)
  return { field: field.key, op, value: emptyValue(field, op) }
}

/** Keeps whatever the user entered when the operator changes shape (one value, a list, a range, none). */
export function convertValue(from: FilterOp, to: FilterOp, value: unknown): unknown {
  const [a, b] = [valueArity(from), valueArity(to)]
  if (a === b) return value
  if (b === "none") return null
  const first = Array.isArray(value) ? (value[0] ?? null) : (value ?? null)
  if (b === "one") return first
  if (b === "many") return first === null || first === "" ? [] : [first]
  return [first, null]
}

/* ------------------------------------------------------------ tree editing */

const update = (group: FilterGroup, path: NodePath, fn: (node: FilterNode) => FilterNode): FilterGroup => {
  if (path.length === 0) return fn(group) as FilterGroup
  const [head, ...rest] = path
  return { ...group, children: group.children.map((c, i) => (i === head ? (rest.length === 0 ? fn(c) : isGroup(c) ? update(c, rest, fn) : c) : c)) }
}

const asCondition = (node: FilterNode): FilterCondition => (isGroup(node) ? { field: "", op: "eq" } : node)

export const setFieldAt = (group: FilterGroup, path: NodePath, field: FieldMeta): FilterGroup => update(group, path, () => defaultCondition(field))

export function setOpAt(group: FilterGroup, path: NodePath, op: FilterOp): FilterGroup {
  return update(group, path, (node) => {
    const c = asCondition(node)
    return { ...c, op, value: convertValue(c.op, op, c.value) }
  })
}

export const setValueAt = (group: FilterGroup, path: NodePath, value: unknown): FilterGroup => update(group, path, (node) => ({ ...asCondition(node), value }))

export const addConditionAt = (group: FilterGroup, path: NodePath, condition: FilterCondition): FilterGroup =>
  update(group, path, (node) => (isGroup(node) ? { ...node, children: [...node.children, condition] } : node))

export const addGroupAt = (group: FilterGroup, path: NodePath): FilterGroup =>
  update(group, path, (node) => (isGroup(node) ? { ...node, children: [...node.children, { op: "and", children: [] } as FilterGroup] } : node))

export const toggleGroupOpAt = (group: FilterGroup, path: NodePath): FilterGroup =>
  update(group, path, (node) => (isGroup(node) ? { ...node, op: node.op === "and" ? "or" : "and" } : node))

export function removeAt(group: FilterGroup, path: NodePath): FilterGroup {
  const [head, ...rest] = path
  if (head === undefined) return group
  if (rest.length === 0) return { ...group, children: group.children.filter((_, i) => i !== head) }
  return { ...group, children: group.children.map((c, i) => (i === head && isGroup(c) ? removeAt(c, rest) : c)) }
}

/* -------------------------------------------------------------- completeness */

const hasText = (v: unknown) => typeof v === "string" && v.trim() !== ""
const filled = (v: unknown) => v !== null && v !== undefined && v !== "" && !Number.isNaN(v)

export function isComplete(c: FilterCondition): boolean {
  switch (valueArity(c.op)) {
    case "none":
      return true
    case "many":
      return Array.isArray(c.value) && c.value.length > 0
    case "range":
      return Array.isArray(c.value) && c.value.length === 2 && c.value.every(filled)
    default:
      return typeof c.value === "string" ? hasText(c.value) : filled(c.value)
  }
}

/** Removes unfinished rules and empty groups so half-typed filters never reach the engine. */
export function prune(group: FilterGroup): FilterGroup {
  const children = group.children.flatMap((node): FilterNode[] => {
    if (!isGroup(node)) return isComplete(node) ? [node] : []
    const inner = prune(node)
    return inner.children.length > 0 ? [inner] : []
  })
  return { ...group, children }
}

/* --------------------------------------------------------------------- text */

function valueText(c: FilterCondition, field: FieldMeta | undefined, locale?: string): string {
  const show = (v: unknown) => {
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return formatDimensionLabel(v, { grain: "day", locale })
    return formatDimensionLabel(v, { key: field?.key === "language" ? "language" : undefined, enumLike: field?.kind === "enum" })
  }
  if (Array.isArray(c.value)) return c.op === "between" ? c.value.map(show).join(" and ") : c.value.map(show).join(", ")
  return show(c.value)
}

/** "Category is Fiction", "Rating ≥ 4", "Pages between 100 and 300". */
export function conditionText(c: FilterCondition, fields: Map<string, FieldMeta>, locale?: string): string {
  const field = fields.get(c.field)
  const name = field?.label ?? c.field
  const op = field?.kind === "array" && c.op === "eq" ? "is" : OP_LABELS[c.op]
  if (valueArity(c.op) === "none") return `${name} ${op}`
  const listOp = c.op === "in" ? OP_LABELS.in : op
  return `${name} ${listOp} ${valueText(c, field, locale)}`
}
