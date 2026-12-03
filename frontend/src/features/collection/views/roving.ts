/**
 * Keyboard navigation over rows of items (shelves, grid rows, rails).
 * Pure: takes the horizontal centre of every item per row and returns where focus goes.
 * Left/Right walk reading order (wrapping across rows), Up/Down land on the item nearest
 * in x, Home/End jump within the row, Ctrl+Home/End to the very first/last item.
 */
export interface Cell {
  row: number
  col: number
}

type Rows = readonly (readonly number[])[]

const PAGE_ROWS = 3

function nearest(centers: readonly number[], x: number): number {
  let best = 0
  for (let i = 1; i < centers.length; i++) if (Math.abs(centers[i] - x) < Math.abs(centers[best] - x)) best = i
  return best
}

/** First row at or after `from` (walking in `dir`) that has items, or -1. */
function occupiedRow(rows: Rows, from: number, dir: 1 | -1): number {
  for (let r = from; r >= 0 && r < rows.length; r += dir) if (rows[r].length > 0) return r
  return -1
}

function step(at: Cell, delta: 1 | -1, rows: Rows): Cell | null {
  const col = at.col + delta
  if (col >= 0 && col < rows[at.row].length) return { row: at.row, col }
  const row = occupiedRow(rows, at.row + delta, delta)
  if (row < 0) return null
  return { row, col: delta === 1 ? 0 : rows[row].length - 1 }
}

function vertical(at: Cell, rowDelta: number, rows: Rows): Cell | null {
  const dir: 1 | -1 = rowDelta > 0 ? 1 : -1
  const wanted = Math.max(0, Math.min(rows.length - 1, at.row + rowDelta))
  // A folded (empty) target row is skipped in the direction of travel, then against it.
  let row = occupiedRow(rows, wanted, dir)
  if (row < 0) row = occupiedRow(rows, wanted, dir === 1 ? -1 : 1)
  if (row < 0 || row === at.row) return null
  return { row, col: nearest(rows[row], rows[at.row][at.col]) }
}

type Mover = (at: Cell, rows: Rows, ctrl: boolean) => Cell | null

const lastCell = (rows: Rows): Cell => ({ row: rows.length - 1, col: rows[rows.length - 1].length - 1 })

const MOVERS: Record<string, Mover> = {
  ArrowRight: (at, rows) => step(at, 1, rows),
  ArrowLeft: (at, rows) => step(at, -1, rows),
  ArrowDown: (at, rows) => vertical(at, 1, rows),
  ArrowUp: (at, rows) => vertical(at, -1, rows),
  PageDown: (at, rows) => vertical(at, PAGE_ROWS, rows),
  PageUp: (at, rows) => vertical(at, -PAGE_ROWS, rows),
  Home: (at, _rows, ctrl) => (ctrl ? { row: 0, col: 0 } : { row: at.row, col: 0 }),
  End: (at, rows, ctrl) => (ctrl ? lastCell(rows) : { row: at.row, col: rows[at.row].length - 1 }),
}

export function moveFocus(key: string, at: Cell, rows: Rows, ctrl = false): Cell | null {
  if (rows.length === 0 || !rows[at.row]?.length) return null
  return MOVERS[key]?.(at, rows, ctrl) ?? null
}

/** Keys the roving handler consumes (so the page does not scroll on arrows). */
export const NAV_KEYS = new Set(["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"])

/**
 * The id that holds the roving tabindex, if that book is still on screen. A filter, a sort or a delete can remove it; then
 * nothing would hold the tab stop and the keyboard could not enter the view, so the caller falls back to its first item (null).
 */
export function liveTabStop(id: string | null, shown: readonly { id: string }[]): string | null {
  return id !== null && shown.some((b) => b.id === id) ? id : null
}
