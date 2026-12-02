/**
 * Content-sized widgets (insight cards, text). Their stored height is only a starting guess: the number of insights
 * and the width decide how tall they really are. The measured height becomes the widget's row count and the
 * widgets around it settle (gravity) so there is neither a tall empty panel nor an overlap.
 */
import { resizeItem, type GridItem } from "./grid-layout"

/** Grid rows needed for a panel `px` tall (n rows are n * row + (n - 1) * gap pixels). */
export function rowsForHeight(px: number, row: number, gap: number): number {
  return Math.max(1, Math.ceil((px + gap) / (row + gap)))
}

/** The layouts after giving each measured widget exactly the rows its content needs. */
export function fitLayouts(items: GridItem[], rows: Readonly<Record<string, number>>): GridItem[] {
  return items.reduce((layout, item) => {
    const needed = rows[item.id]
    return needed === undefined ? layout : resizeItem(layout, item.id, item.w, needed)
  }, items)
}
