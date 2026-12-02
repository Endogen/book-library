import type { Insight } from "@/lib/api/schemas/analytics"
import { humanize } from "./format"

export const kindLabel = (kind: string): string => humanize(kind || "other")

/** Kinds present in the feed, the one with the highest-priority finding first. */
export function kindsOf(items: Insight[]): string[] {
  const best = new Map<string, number>()
  for (const i of items) best.set(i.kind, Math.max(best.get(i.kind) ?? -Infinity, i.priority))
  return [...best.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k)
}

/** The feed narrowed to one kind (all of it when none, or when the kind is gone from the data). */
export function narrowByKind(items: Insight[], kind: string | null): Insight[] {
  if (!kind || !items.some((i) => i.kind === kind)) return items
  return items.filter((i) => i.kind === kind)
}
