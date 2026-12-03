/**
 * Reusable bridge between the collection's flat `BookFilters` and the analytics `FilterGroup`
 * tree, plus the URL form of a group (`?f=<json>`). Together with `codec.ts` this is the ONE filter
 * vocabulary: a chart mark's drill-down filter can open the collection (`drilldownHref`), and the
 * collection's active filters can scope any analytics query (`bookFiltersToGroup`).
 */
import {
  emptyGroup,
  filterGroupSchema,
  isGroup,
  type FilterCondition,
  type FilterGroup,
  type FilterNode,
} from "@/lib/api/schemas/analytics"
import {
  emptyFilters,
  FLAG_FIELDS,
  MULTI_FIELDS,
  parseFilters,
  serializeFilters,
  type BookFilters,
  type FlagField,
  type MultiField,
  type NumberField,
} from "./codec"

/** URL key holding a serialized group (explorer state, dashboard global filter). */
export const GROUP_PARAM = "f"

/* ------------------------------------------------------------ tree helpers */

export function flattenConditions(group: FilterGroup): FilterCondition[] {
  return group.children.flatMap((n) => (isGroup(n) ? flattenConditions(n) : [n]))
}

export const countConditions = (group: FilterGroup): number => flattenConditions(group).length

/** Combines groups with AND, dropping empty ones. */
export function andGroups(...groups: (FilterGroup | null | undefined)[]): FilterGroup {
  const parts = groups.filter((g): g is FilterGroup => !!g && g.children.length > 0)
  if (parts.length === 1) return parts[0]
  return { op: "and", children: parts }
}

export const addCondition = (group: FilterGroup, condition: FilterCondition): FilterGroup => ({
  ...group,
  children: [...group.children, condition],
})

/** Removes the node at `path` (child indexes from the root). */
export function removeNode(group: FilterGroup, path: readonly number[]): FilterGroup {
  const [head, ...rest] = path
  if (head === undefined) return group
  if (rest.length === 0) return { ...group, children: group.children.filter((_, i) => i !== head) }
  return {
    ...group,
    children: group.children.map((n: FilterNode, i) => (i === head && isGroup(n) ? removeNode(n, rest) : n)),
  }
}

/* ---------------------------------------------------------------- URL form */

export function serializeGroup(group: FilterGroup): string | null {
  return countConditions(group) === 0 ? null : JSON.stringify(group)
}

/** Lenient: a hand-edited or stale URL yields an empty group, never an exception. */
export function parseGroup(raw: string | null | undefined): FilterGroup {
  if (!raw) return emptyGroup()
  try {
    const parsed = filterGroupSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : emptyGroup()
  } catch {
    return emptyGroup()
  }
}

/* --------------------------------------------- BookFilters <-> FilterGroup */

const ALL_OF: readonly MultiField[] = ["author", "tag", "category"] // repeated values must ALL match
const ANY_OF: readonly MultiField[] = ["rarity", "condition", "read_status", "binding", "language"]

/** Collection number filter -> [analytics field, op]. */
const RANGES: Record<NumberField, readonly [string, "gte" | "lte"]> = {
  rating_min: ["rating", "gte"],
  pages_min: ["pages", "gte"],
  pages_max: ["pages", "lte"],
  year_min: ["published_year", "gte"],
  year_max: ["published_year", "lte"],
  price_min: ["price", "gte"],
  price_max: ["price", "lte"],
}

const cond = (field: string, op: FilterCondition["op"], value?: unknown): FilterCondition => ({ field, op, value })
const numberKeys = Object.keys(RANGES) as NumberField[]

function multiConditions(filters: BookFilters): FilterCondition[] {
  const all = ALL_OF.flatMap((key) => filters[key].map((v) => cond(key, "eq", v)))
  const any = ANY_OF.filter((key) => filters[key].length > 0).map((key) => cond(key, "in", filters[key]))
  return [...all, ...any]
}

function scalarConditions(filters: BookFilters): FilterCondition[] {
  const flags = FLAG_FIELDS.filter((k) => filters[k]).map((k) => cond(k, "eq", true))
  const numbers = numberKeys.filter((k) => filters[k] !== undefined).map((k) => cond(RANGES[k][0], RANGES[k][1], filters[k]))
  return [...flags, ...numbers]
}

/** The collection's active filters as an analytics filter (sort is irrelevant and dropped). */
export function bookFiltersToGroup(filters: BookFilters): FilterGroup {
  const text = filters.q?.trim() ? [cond("title", "contains", filters.q.trim())] : []
  return { op: "and", children: [...text, ...multiConditions(filters), ...scalarConditions(filters)] }
}

const toStrings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [String(value)])

/**
 * An ANY-of field (rarity, ...) can be set once: two ANDed conditions on it intersect, which one list cannot say.
 * Values the collection does not know (`rarity eq mythic`) cannot be expressed either: dropping them would list every book.
 */
function applyMulti(filters: BookFilters, c: FilterCondition): boolean {
  const key = c.field as MultiField
  if ((ALL_OF as readonly string[]).includes(c.field) && c.op === "eq") return (filters[key].push(...toStrings(c.value)), true)
  if (!(ANY_OF as readonly string[]).includes(c.field) || (c.op !== "eq" && c.op !== "in")) return false
  const values = toStrings(c.value)
  const allowed: readonly string[] | null = MULTI_FIELDS[key]
  if (filters[key].length > 0 || values.length === 0 || (allowed && !values.every((v) => allowed.includes(v)))) return false
  filters[key].push(...values)
  return true
}

/** Two bounds on the same field (`rating >= 3` AND `rating >= 4`) cannot both be kept in one number. */
function applyRange(filters: BookFilters, c: FilterCondition): boolean {
  const num = numberKeys.find((k) => RANGES[k][0] === c.field && RANGES[k][1] === c.op)
  if (!num || typeof c.value !== "number" || filters[num] !== undefined) return false
  filters[num] = c.value
  return true
}

function applyCondition(filters: BookFilters, c: FilterCondition): boolean {
  if (c.field === "title" && c.op === "contains") return filters.q === undefined && ((filters.q = String(c.value)), true)
  if ((FLAG_FIELDS as readonly string[]).includes(c.field)) return c.op === "eq" && c.value === true && ((filters[c.field as FlagField] = true), true)
  return applyMulti(filters, c) || applyRange(filters, c)
}

/**
 * Inverse of `bookFiltersToGroup`. Returns null when the group is not a flat AND of conditions the
 * collection understands (OR groups, other operators, unknown fields), so callers can hide the
 * "open in collection" link instead of showing a wrong list.
 */
export function groupToBookFilters(group: FilterGroup): BookFilters | null {
  if (group.op !== "and") return null
  const filters = emptyFilters()
  for (const node of group.children) {
    if (isGroup(node) || !applyCondition(filters, node)) return null
  }
  return parseFilters(serializeFilters(filters)) // sanitises enum values, dedupes
}

/** Collection URL for a drill-down filter, or null when it cannot be expressed there. */
export function drilldownHref(group: FilterGroup): string | null {
  const filters = groupToBookFilters(group)
  if (!filters) return null
  const qs = serializeFilters(filters).toString()
  return qs ? `/?${qs}` : "/"
}
