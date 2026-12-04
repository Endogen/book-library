/**
 * Cross-filter state: a click on a mark in one widget narrows every OTHER widget (the source keeps showing all its
 * marks, with the selected one highlighted). Entries live in the URL (`?x=`), so a filtered view is a shareable link.
 */
import type { FilterGroup } from "@/lib/api/schemas/analytics"

export interface CrossFilter {
  id: string
  /** Widget that owns the selection. */
  widget: string
  /** Chip text, e.g. "Category: Fiction". */
  label: string
  filter: FilterGroup
}

const same = (a: FilterGroup, b: FilterGroup) => JSON.stringify(a) === JSON.stringify(b)

/** Click semantics: the selected mark again clears; another mark of the same widget replaces (unless `additive`). */
export function toggleCross(list: CrossFilter[], entry: CrossFilter, additive = false): CrossFilter[] {
  const existing = list.find((c) => c.widget === entry.widget && same(c.filter, entry.filter))
  if (existing) return list.filter((c) => c !== existing)
  return [...(additive ? list : list.filter((c) => c.widget !== entry.widget)), entry]
}

/** Filters a widget must apply: everyone's selections except its own. */
export const crossFor = (list: CrossFilter[], widget: string): FilterGroup[] => list.filter((c) => c.widget !== widget).map((c) => c.filter)

/** Indexes of mark filters (`drill`, or `markFilters` for composite marks too) currently selected in `widget` (to highlight marks). */
export function selectedMarks(list: CrossFilter[], widget: string, drill: readonly (FilterGroup | null)[]): Set<number> {
  const own = list.filter((c) => c.widget === widget)
  const out = new Set<number>()
  drill.forEach((d, i) => d && own.some((c) => same(c.filter, d)) && out.add(i))
  return out
}

export const removeCross = (list: CrossFilter[], id: string): CrossFilter[] => list.filter((c) => c.id !== id)
