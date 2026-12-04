/**
 * Layout engine of the 12-column dashboard grid (pure, immutable). Same model as the backend's `Layout`:
 * `x`/`w` count columns, `y`/`h` count rows. Vertical gravity: after every edit items sit as high as possible.
 */

export const COLS = 12

export interface GridItem {
  id: string
  x: number
  y: number
  w: number
  h: number
  minW?: number
  minH?: number
}

export function collides(a: GridItem, b: GridItem): boolean {
  if (a.id === b.id) return false
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

const byPosition = (a: GridItem, b: GridItem) => a.y - b.y || a.x - b.x
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const collidesAny = (item: GridItem, placed: GridItem[]) => placed.some((p) => collides(item, p))

/** Highest row (smallest y) at which `item` fits among `placed`. */
function dropTo(item: GridItem, placed: GridItem[]): number {
  let y = 0
  while (collidesAny({ ...item, y }, placed) && y < 10_000) y++
  return y
}

/** Gravity: every item moves up until it rests on the top edge or another item. */
export function compact(items: GridItem[]): GridItem[] {
  const placed: GridItem[] = []
  for (const item of [...items].sort(byPosition)) placed.push({ ...item, y: dropTo(item, placed) })
  return items.map((i) => placed.find((p) => p.id === i.id) as GridItem)
}

/** Places `anchor` first (it keeps its cell), then settles everyone else around it. */
function settle(items: GridItem[], anchor: GridItem): GridItem[] {
  const placed: GridItem[] = [anchor]
  const others = items.filter((i) => i.id !== anchor.id).sort(byPosition)
  for (const item of others) {
    const pushed = collidesAny(item, placed) ? { ...item, y: Math.max(item.y, dropFrom(item, placed)) } : item
    placed.push({ ...pushed, y: dropTo(pushed, placed) })
  }
  return compact(items.map((i) => placed.find((p) => p.id === i.id) as GridItem))
}

/** First y at or below `item.y` where it no longer collides. */
function dropFrom(item: GridItem, placed: GridItem[]): number {
  let y = item.y
  while (collidesAny({ ...item, y }, placed) && y < 10_000) y++
  return y
}

export function moveItem(items: GridItem[], id: string, x: number, y: number): GridItem[] {
  const target = items.find((i) => i.id === id)
  if (!target) return compact(items)
  return settle(items, { ...target, x: clamp(x, 0, COLS - target.w), y: Math.max(0, y) })
}

export function resizeItem(items: GridItem[], id: string, w: number, h: number): GridItem[] {
  const target = items.find((i) => i.id === id)
  if (!target) return compact(items)
  const nextW = clamp(w, Math.min(target.minW ?? 1, COLS - target.x), COLS - target.x)
  return settle(items, { ...target, w: nextW, h: Math.max(target.minH ?? 1, h) })
}

/** Adds `item` in the first free slot (row by row, left to right). */
export function addItem(items: GridItem[], item: GridItem): GridItem[] {
  const w = Math.min(item.w, COLS)
  for (let y = 0; y < 10_000; y++) {
    for (let x = 0; x + w <= COLS; x++) {
      const candidate = { ...item, w, x, y }
      if (!collidesAny(candidate, items)) return [...items, candidate]
    }
  }
  return [...items, { ...item, x: 0, y: bottomOf(items) }]
}

export const bottomOf = (items: GridItem[]): number => items.reduce((m, i) => Math.max(m, i.y + i.h), 0)

/** First free slot for `item` at or after the cursor in reading order (row `y`, then column `x`). */
function slotFrom(item: GridItem, placed: GridItem[], cursor: { x: number; y: number }): GridItem {
  const w = Math.min(item.w, COLS)
  for (let y = cursor.y; y < cursor.y + 10_000; y++) {
    for (let x = y === cursor.y ? cursor.x : 0; x + w <= COLS; x++) {
      const candidate = { ...item, w, x, y }
      if (!collidesAny(candidate, placed)) return candidate
    }
  }
  return { ...item, w, x: 0, y: bottomOf(placed) }
}

/**
 * Re-lays items out in the given order, left to right, wrapping rows (used by the touch/stack editor). The cursor
 * never moves backwards, so a later item cannot backfill a gap before an earlier one and the order is kept.
 */
export function flow(order: GridItem[]): GridItem[] {
  const placed: GridItem[] = []
  let cursor = { x: 0, y: 0 }
  for (const item of order) {
    const slot = slotFrom(item, placed, cursor)
    placed.push(slot)
    cursor = { x: slot.x + slot.w, y: slot.y }
  }
  return placed
}

/** Moves `id` one step in reading order (-1 earlier, +1 later) and re-flows the layout. */
export function swapOrder(items: GridItem[], id: string, direction: -1 | 1): GridItem[] {
  const order = [...items].sort(byPosition)
  const i = order.findIndex((o) => o.id === id)
  const j = i + direction
  if (i < 0 || j < 0 || j >= order.length) return order
  ;[order[i], order[j]] = [order[j], order[i]]
  return order
}

/** Whole cells covered by a pointer movement of `deltaPx` (cell = size + gap). */
export function snapDelta(deltaPx: number, cellSize: number, gap: number): number {
  return Math.round(deltaPx / (cellSize + gap))
}
