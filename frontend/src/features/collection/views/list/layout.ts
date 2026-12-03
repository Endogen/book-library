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

/** How far a column may shrink below its default width before the table scrolls instead: past this it stops being readable. */
const SHRINK_FLOOR = 0.6

export interface Elastic {
  /** The cover: a fixed thumbnail. */
  fixed?: boolean
  min: number
}

/**
 * Shrink-to-fit: when the columns add up to more than the table, the columns the owner has not sized themselves give
 * way (each in proportion to how much it can give, down to 60% of its width or its minimum) until the table fits, or
 * they are all at that floor and it scrolls sideways. A column the owner has set, and the one being dragged, keep their width. This
 * only changes how the columns are drawn, never what is stored.
 */
export function fillWidths<T extends { id: string; width: number }>(columns: readonly T[], container: number, spec: (id: string) => Elastic, sized: ReadonlySet<string>, dragging?: string): T[] {
  const floor = (id: string, width: number) => Math.max(spec(id).min, Math.ceil(width * SHRINK_FLOOR))
  const give = (c: T) => (spec(c.id).fixed || sized.has(c.id) || c.id === dragging ? 0 : Math.max(0, c.width - floor(c.id, c.width)))
  const total = SELECT_WIDTH + columns.reduce((sum, c) => sum + c.width, 0)
  const slack = columns.reduce((sum, c) => sum + give(c), 0)
  if (container <= 0 || total <= container || slack === 0) return [...columns]
  const take = Math.min(total - container, slack) / slack
  return columns.map((c) => ({ ...c, width: Math.floor(c.width - give(c) * take) }))
}
