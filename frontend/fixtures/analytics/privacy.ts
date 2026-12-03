/**
 * What the owner keeps private in the analytics catalog. The backend flags it (`owner_only` in the catalog snapshot, the
 * single source of truth); a visitor who asks for any of it gets 403 `owner_only` (`services/analytics/privacy.py`).
 */
import type { FilterNode } from "../../src/lib/api/schemas/analytics.ts"
import { catalog } from "./engine.ts"

const flagged = (entries: { key: string; owner_only?: boolean }[]): ReadonlySet<string> => new Set(entries.filter((e) => e.owner_only).map((e) => e.key))

const MEASURES = flagged(catalog().measures)
const DIMENSIONS = flagged(catalog().dimensions)
/** A filter may name any dimension or any filter-only field. */
const FIELDS = new Set([...DIMENSIONS, ...flagged(catalog().fields)])

function fieldsIn(node: FilterNode | undefined): string[] {
  if (!node) return []
  return "children" in node ? node.children.flatMap(fieldsIn) : [node.field]
}

interface QueryLike {
  measures?: string[]
  dimensions?: string[]
  filter?: FilterNode
  date_field?: string
}

/** The owner-only keys a query (or drill-down) talks about, sorted. */
export function privateKeysIn(query: QueryLike): string[] {
  const found = [
    ...(query.measures ?? []).filter((k) => MEASURES.has(k)),
    ...(query.dimensions ?? []).filter((k) => DIMENSIONS.has(k)),
    ...fieldsIn(query.filter).filter((k) => FIELDS.has(k)),
    ...(query.date_field && DIMENSIONS.has(query.date_field) ? [query.date_field] : []),
  ]
  return [...new Set(found)].sort()
}
