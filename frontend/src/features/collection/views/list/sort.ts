import type { Sort, SortKey } from "@/lib/filters/codec"

export type Direction = "asc" | "desc"

/** The direction the list is sorted in for this key, or null when another key is sorted. */
export function directionFor(current: Sort, key: SortKey): Direction | null {
  if (current === key) return "asc"
  if (current === `-${key}`) return "desc"
  return null
}

/** What a click on a sortable header sets: a new column starts in its natural direction, the same column flips. */
export function nextSort(current: Sort, key: SortKey, descFirst: boolean): Sort {
  const direction = directionFor(current, key)
  const next: Direction = direction ? (direction === "asc" ? "desc" : "asc") : descFirst ? "desc" : "asc"
  return next === "desc" ? `-${key}` : key
}
