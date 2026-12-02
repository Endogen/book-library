/**
 * Page <-> spread arithmetic for the two-page book and the single-page (phone) book.
 *
 * Spread mode: spread i shows pages (2i-1, 2i). Page 0 is the first right-hand page and the
 * left-hand side of spread 0 is the inside of the front cover (an endpaper, `left: null`).
 * Single mode: spread i is page i.
 */
export type LayoutMode = "spread" | "single"

export interface SpreadPages {
  left: number | null
  right: number | null
}

/** Desktop and landscape tablets get two pages, everything else one. */
export function layoutModeFor(width: number, height: number): LayoutMode {
  return width >= 860 && width / height >= 1.15 ? "spread" : "single"
}

export function spreadCount(pageCount: number, mode: LayoutMode): number {
  if (pageCount <= 0) return 0
  return mode === "spread" ? Math.floor(pageCount / 2) + 1 : pageCount
}

const inRange = (page: number, pageCount: number) => (page >= 0 && page < pageCount ? page : null)

export function pagesOfSpread(spread: number, mode: LayoutMode, pageCount: number): SpreadPages {
  if (mode === "single") return { left: null, right: inRange(spread, pageCount) }
  return { left: inRange(2 * spread - 1, pageCount), right: inRange(2 * spread, pageCount) }
}

export function spreadOfPage(page: number, mode: LayoutMode): number {
  return mode === "spread" ? Math.ceil(Math.max(0, page) / 2) : Math.max(0, page)
}

export function clampSpread(spread: number, pageCount: number, mode: LayoutMode): number {
  return Math.min(Math.max(0, spread), Math.max(0, spreadCount(pageCount, mode) - 1))
}

/** The page the reader is "on": the left page of a spread when there is one, so a bookmark sticks to what is read first. */
export function leadPage(spread: number, mode: LayoutMode, pageCount: number): number {
  const { left, right } = pagesOfSpread(spread, mode, pageCount)
  return Math.min(left ?? right ?? 0, Math.max(0, pageCount - 1))
}

/** Page box that fits the stage: pages keep `aspect` (width / height) and leave room for the book's thickness. */
export function fitPageBox(stage: { width: number; height: number }, mode: LayoutMode, aspect: number): { width: number; height: number } {
  const perSpread = mode === "spread" ? 2 : 1
  const availW = Math.max(0, stage.width - (mode === "spread" ? 48 : 16))
  const availH = Math.max(0, stage.height - 24)
  const height = Math.floor(Math.min(availH, availW / perSpread / aspect))
  return { width: Math.floor(height * aspect), height }
}

export interface TurnPages {
  /** Page shown on the left / right while the leaf is in the air. Raw indexes: below 0 is the endpaper, past the end is blank. */
  leftStatic: number
  rightStatic: number
  /** The two sides of the turning leaf. */
  leafFront: number
  leafBack: number
}

/**
 * Which page sits where during a turn from `spread` in direction `dir` (1 forward, -1 back).
 * Forward: the right page lifts and lands on the left as its back. Backward: the left page lifts and lands on the right.
 */
export function turnPages(spread: number, dir: 1 | -1, mode: LayoutMode): TurnPages {
  if (mode === "single") {
    // The leaf's back is the blank reverse of the sheet.
    return dir === 1
      ? { leftStatic: -1, rightStatic: spread + 1, leafFront: spread, leafBack: -1 }
      : { leftStatic: -1, rightStatic: spread, leafFront: spread - 1, leafBack: -1 }
  }
  return dir === 1
    ? { leftStatic: 2 * spread - 1, rightStatic: 2 * spread + 2, leafFront: 2 * spread, leafBack: 2 * spread + 1 }
    : { leftStatic: 2 * spread - 3, rightStatic: 2 * spread, leafFront: 2 * spread - 2, leafBack: 2 * spread - 1 }
}
