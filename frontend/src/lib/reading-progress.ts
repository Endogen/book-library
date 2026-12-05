/** How far into a book the open read is, in whole percent (capped at 100); null without a page or a page count. */
export function readingPercent(page: number | null | undefined, total: number | null | undefined): number | null {
  if (page === null || page === undefined || !total) return null
  return Math.min(100, Math.max(0, Math.round((page / total) * 100)))
}
