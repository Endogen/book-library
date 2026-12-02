/** Page arithmetic for EPUB chapters laid out in CSS columns: chapter c is `counts[c]` columns wide. */

/** Number of columns a chapter occupies, from the scroll width of its column flow. */
export function columnCount(scrollWidth: number, width: number, gap: number): number {
  if (!(width > 0) || !(scrollWidth > 0)) return 1
  return Math.max(1, Math.round((scrollWidth + gap) / (width + gap)))
}

/** Pages before each chapter. Chapters that are not measured yet count as zero pages. */
export function chapterOffsets(counts: readonly (number | undefined)[]): number[] {
  const out: number[] = []
  let sum = 0
  for (const c of counts) {
    out.push(sum)
    sum += c ?? 0
  }
  return out
}

export function totalPages(counts: readonly (number | undefined)[]): number {
  return counts.reduce<number>((sum, c) => sum + (c ?? 0), 0)
}

/** Column of a chapter that a fraction (0..1) falls into. */
export function columnOfFraction(f: number, count: number): number {
  return Math.min(count - 1, Math.max(0, Math.floor(f * count)))
}

/** The fraction stored for a column: its middle, so rounding never lands on the neighbour. */
export function fractionOfColumn(column: number, count: number): number {
  return (column + 0.5) / count
}

/** Global page showing a place in chapter `c`, or -1 when that chapter is not measured yet. */
export function pageOfChapterFraction(counts: readonly (number | undefined)[], c: number, f: number): number {
  const count = counts[c]
  if (count === undefined) return -1
  return chapterOffsets(counts)[c] + columnOfFraction(f, count)
}

/** Chapter and column of a global page. */
export function locatePage(counts: readonly (number | undefined)[], page: number): { chapter: number; column: number; count: number } | null {
  let start = 0
  for (let c = 0; c < counts.length; c++) {
    const n = counts[c] ?? 0
    if (page < start + n) return { chapter: c, column: Math.max(0, page - start), count: n }
    start += n
  }
  return null
}

/** Horizontal shift that brings a column into the viewport. */
export const columnShift = (column: number, width: number, gap: number): number => -column * (width + gap)

/** Order in which chapters are measured: the one being read first, then front to back. */
export function measureOrder(total: number, focus: number): number[] {
  const f = Math.min(Math.max(0, focus), Math.max(0, total - 1))
  const order = Array.from({ length: total }, (_, i) => i)
  return total === 0 ? [] : [f, ...order.filter((i) => i !== f)]
}
