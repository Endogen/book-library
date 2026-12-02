/**
 * Library Health widgets count books with something missing ("Without a cover"). When such a count is zero the library
 * is in good shape, so the widget shows an "all clear" state instead of a bare 0 or an empty chart.
 */
import type { FilterGroup, Widget } from "@/lib/api/schemas/analytics"
import { flattenConditions } from "@/lib/filters/group"

/** True when the widget's own filter selects books that lack something. */
export function isIssueQuery(widget: Pick<Widget, "query">): boolean {
  const filter: FilterGroup | undefined = widget.query?.filter
  if (!filter) return false
  return flattenConditions(filter).some((c) => c.op === "is_null" || (c.field.startsWith("has_") && c.value === false) || (c.field.startsWith("has_") && c.value === "false"))
}
