/**
 * Drill-down scope: the books behind a mark are the widget's own filter + the clicked mark's rules + the date range in
 * force. Result `drill` filters carry only the mark's rules, so the rest is added here.
 */
import type { AnalyticsQuery, DateRange, FilterGroup, ResolvedRange } from "@/lib/api/schemas/analytics"
import { andGroups } from "@/lib/filters/group"

export interface DrillScope {
  /** Widget filter (global + cross filters included) AND the mark's rules. */
  filter: FilterGroup
  dateRange: DateRange | null
  dateField?: string
  /** The range as the engine resolved it (concrete dates), used for links that cannot carry a preset. */
  resolved: ResolvedRange | null
}

export function drillScope(query: AnalyticsQuery, drill: FilterGroup, resolved: ResolvedRange | null | undefined): DrillScope {
  const range = query.date_range ?? null
  return { filter: andGroups(query.filter, drill), dateRange: range === "all" ? null : range, dateField: query.date_field, resolved: resolved ?? null }
}

/** The scope as one self-contained filter (for the collection URL): the date range becomes a `between` rule. */
export function scopeFilter(scope: DrillScope): FilterGroup {
  if (!scope.dateRange || !scope.resolved) return scope.filter
  const { field, from, to } = scope.resolved
  return andGroups(scope.filter, { op: "and", children: [{ field, op: "between", value: [from, to] }] })
}
