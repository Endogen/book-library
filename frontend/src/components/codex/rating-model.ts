/** Pure rules of the star rating control: pointer to value, keys to value, and how each star is drawn. */

export const MAX_RATING = 5
export const RATING_STEP = 0.5

export interface StarRect {
  left: number
  width: number
}

const clamp = (n: number) => Math.min(MAX_RATING, Math.max(0, n))

/**
 * The rating under a pointer. Every star has a left half (x.5) and a right half (x.0), decided from the pointer's
 * position inside THAT star's own box, never from the control as a whole (which would also contain the gaps, the
 * number label and a Clear button, so the right half of the last star could not reach 5). A point in a gap snaps to
 * the nearest star; left of the row answers 0.5, right of the row answers 5. Null when there is nothing to measure.
 */
export function valueAtPoint(x: number, rects: readonly StarRect[]): number | null {
  if (rects.length === 0 || rects.some((r) => !(r.width > 0))) return null
  let best = 0
  let bestDistance = Infinity
  rects.forEach((r, i) => {
    const distance = x < r.left ? r.left - x : x > r.left + r.width ? x - (r.left + r.width) : 0
    if (distance < bestDistance) {
      best = i
      bestDistance = distance
    }
  })
  const r = rects[best]
  return Math.min(MAX_RATING, best + (x < r.left + r.width / 2 ? 0.5 : 1))
}

/** Keyboard model of a slider: arrows step by half a star, Page keys by one, Home = 0, End = 5. Null for other keys. */
export function stepRating(key: string, current: number): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return clamp(current + RATING_STEP)
    case "ArrowLeft":
    case "ArrowDown":
      return clamp(current - RATING_STEP)
    case "PageUp":
      return clamp(current + 1)
    case "PageDown":
      return clamp(current - 1)
    case "Home":
      return 0
    case "End":
      return MAX_RATING
    default:
      return null
  }
}

/** `aria-valuetext` of the editable slider. */
export function ratingText(value: number | null): string {
  return value === null || value === 0 ? "Not rated" : `${value} out of ${MAX_RATING}`
}

export interface StarTone {
  /** Share (0..1) of the star filled in the committed colour. */
  solid: number
  /** Share (0..1) covered by the lighter layer: the part a click would add or remove. */
  ghost: number
  ghostKind: "none" | "add" | "remove"
}

const share = (index: number, value: number) => Math.max(0, Math.min(1, value - index))

/**
 * How star `index` is drawn while `preview` (the hovered value, or null) differs from the `committed` value. The solid
 * part is what stays after the click; the ghost layer shows what the click would add (lighter brass) or take away
 * (faint), so the owner sees exactly what will happen.
 */
export function starTones(index: number, committed: number, preview: number | null): StarTone {
  if (preview === null || preview === committed) {
    const s = share(index, committed)
    return { solid: s, ghost: s, ghostKind: "none" }
  }
  const low = Math.min(committed, preview)
  const high = Math.max(committed, preview)
  return { solid: share(index, low), ghost: share(index, high), ghostKind: preview > committed ? "add" : "remove" }
}
