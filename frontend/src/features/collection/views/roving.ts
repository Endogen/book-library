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

function step(at: Cell, delta: 1 | -1, rows: Rows): Cell | null {
  const col = at.col + delta
  if (col >= 0 && col < rows[at.row].length) return { row: at.row, col }
  const row = at.row + delta
  if (row < 0 || row >= rows.length || rows[row].length === 0) return null
  return { row, col: delta === 1 ? 0 : rows[row].length - 1 }
}

function vertical(at: Cell, rowDelta: number, rows: Rows): Cell | null {
  let row = at.row + rowDelta
  row = Math.max(0, Math.min(rows.length - 1, row))
  if (row === at.row || rows[row].length === 0) return null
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
