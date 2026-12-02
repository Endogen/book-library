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

const PAGE_ROWS = 3

function nearest(centers: readonly number[], x: number): number {
  let best = 0
  for (let i = 1; i < centers.length; i++) if (Math.abs(centers[i] - x) < Math.abs(centers[best] - x)) best = i
  return best
}

function step(at: Cell, delta: 1 | -1, rows: readonly (readonly number[])[]): Cell | null {
  const col = at.col + delta
  if (col >= 0 && col < rows[at.row].length) return { row: at.row, col }
  const row = at.row + delta
  if (row < 0 || row >= rows.length || rows[row].length === 0) return null
  return { row, col: delta === 1 ? 0 : rows[row].length - 1 }
}

function vertical(at: Cell, rowDelta: number, rows: readonly (readonly number[])[]): Cell | null {
  let row = at.row + rowDelta
  row = Math.max(0, Math.min(rows.length - 1, row))
  if (row === at.row || rows[row].length === 0) return null
  return { row, col: nearest(rows[row], rows[at.row][at.col]) }
}

export function moveFocus(key: string, at: Cell, rows: readonly (readonly number[])[], ctrl = false): Cell | null {
  if (rows.length === 0 || !rows[at.row]?.length) return null
  switch (key) {
    case "ArrowRight":
      return step(at, 1, rows)
    case "ArrowLeft":
      return step(at, -1, rows)
    case "ArrowDown":
      return vertical(at, 1, rows)
    case "ArrowUp":
      return vertical(at, -1, rows)
    case "PageDown":
      return vertical(at, PAGE_ROWS, rows)
    case "PageUp":
      return vertical(at, -PAGE_ROWS, rows)
    case "Home":
      return ctrl ? { row: 0, col: 0 } : { row: at.row, col: 0 }
    case "End": {
      const last = rows.length - 1
      return ctrl ? { row: last, col: rows[last].length - 1 } : { row: at.row, col: rows[at.row].length - 1 }
    }
    default:
      return null
  }
}

/** Keys the roving handler consumes (so the page does not scroll on arrows). */
export const NAV_KEYS = new Set(["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"])
