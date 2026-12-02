/** Pure helpers for PDF pages: fitting a page into a box and locating search hits in text items. */

export interface PdfTextItem {
  str: string
  /** [a, b, c, d, e, f]; e, f is the baseline start in PDF user space (origin bottom-left, y up). */
  transform: readonly number[]
  width: number
  height: number
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** Size of a PDF page scaled to fit inside a box (contain). */
export function fitInto(page: { width: number; height: number }, box: { width: number; height: number }): { width: number; height: number; scale: number } {
  if (!(page.width > 0) || !(page.height > 0)) return { width: box.width, height: box.height, scale: 1 }
  const scale = Math.min(box.width / page.width, box.height / page.height)
  return { width: page.width * scale, height: page.height * scale, scale }
}

/** Every text item joined with spaces, the way search reads a page. */
export function pageText(items: readonly PdfTextItem[]): string {
  return items
    .map((i) => i.str)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
}

/** Boxes (user space, y up) covering each occurrence of `needle` inside the text items. */
export function matchBoxes(items: readonly PdfTextItem[], needle: string): Box[] {
  const n = needle.trim().toLowerCase()
  if (!n) return []
  const out: Box[] = []
  for (const item of items) {
    const str = item.str.toLowerCase()
    if (!str) continue
    const height = item.height || Math.abs(item.transform[3]) || 10
    for (let at = str.indexOf(n); at !== -1; at = str.indexOf(n, at + n.length)) {
      out.push({
        x: item.transform[4] + (item.width * at) / str.length,
        y: item.transform[5] - height * 0.22,
        w: (item.width * n.length) / str.length,
        h: height * 1.1,
      })
    }
  }
  return out
}

/** Text around a hit, trimmed with ellipses. */
export function snippetAt(text: string, at: number, length: number, before = 36, after = 60): string {
  const from = Math.max(0, at - before)
  const to = Math.min(text.length, at + length + after)
  return `${from > 0 ? "…" : ""}${text.slice(from, to)}${to < text.length ? "…" : ""}`
}

/** Positions of every occurrence of `needle` (case-insensitive), at most `limit`. */
export function occurrences(text: string, needle: string, limit: number): number[] {
  const n = needle.trim().toLowerCase()
  const hay = text.toLowerCase()
  const out: number[] = []
  if (!n) return out
  for (let at = hay.indexOf(n); at !== -1 && out.length < limit; at = hay.indexOf(n, at + n.length)) out.push(at)
  return out
}
