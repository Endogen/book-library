import type { ListDensity } from "./column-config"

/** Row heights leave room for the 2:3 cover thumbnail of each density; none is under the 44px touch target. */
export const ROW_HEIGHT: Record<ListDensity, number> = { compact: 44, comfortable: 64, spacious: 92 }
export const HEADER_HEIGHT = 44
/** The leading checkbox column. */
export const SELECT_WIDTH = 48
/** Height of the sticky site header the column header docks under. */
export const SITE_HEADER = 56
export const DENSITY_LABELS: Record<ListDensity, string> = { compact: "Compact", comfortable: "Comfortable", spacious: "Spacious" }

/** Share of the table's width the pinned columns may take before pinning would leave no room to scroll. */
const PIN_BUDGET = 0.6

/**
 * Left offsets of the columns that stay put when the table scrolls sideways: the leading columns up to
 * and including the first resizable one (so a cover thumbnail is pinned together with its title), or
 * just the first column when that would take too much of the screen.
 */
export function pinnedLefts(columns: readonly { width: number; fixed: boolean }[], container: number): number[] {
  const lefts: number[] = []
  let left = SELECT_WIDTH
  for (const column of columns) {
    lefts.push(left)
    left += column.width
    if (!column.fixed) break
  }
  const fits = left <= container * PIN_BUDGET
  return fits ? lefts : lefts.slice(0, 1)
}
