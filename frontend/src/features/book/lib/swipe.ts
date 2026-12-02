/** Pointer-gesture decisions for the preview (prev/next swipe) and neighbour lookup. Pure. */

export type SwipeIntent = "next" | "previous" | null

const DISTANCE = 72
const VELOCITY = 480

/**
 * Horizontal swipe -> intent. A swipe left goes to the next book. Mostly-vertical drags (scrolling the sheet)
 * and short slow drags do nothing.
 */
export function swipeIntent(offset: { x: number; y: number }, velocityX: number): SwipeIntent {
  if (Math.abs(offset.y) > Math.abs(offset.x) * 0.8) return null
  const far = Math.abs(offset.x) >= DISTANCE
  const fast = Math.abs(velocityX) >= VELOCITY && Math.abs(offset.x) >= 24
  if (!far && !fast) return null
  return offset.x < 0 ? "next" : "previous"
}

export interface Neighbors {
  previous: string | null
  next: string | null
  /** 1-based position within the list, or null when the book is not in it. */
  position: number | null
  total: number
}

export function neighborsOf(ids: readonly string[], id: string): Neighbors {
  const i = ids.indexOf(id)
  if (i < 0) return { previous: null, next: null, position: null, total: ids.length }
  return { previous: ids[i - 1] ?? null, next: ids[i + 1] ?? null, position: i + 1, total: ids.length }
}
