import { textWidth as estimateWidth } from "@/lib/chart-text"

/** Chip metrics; keep in step with the classes in `cells.tsx` (`text-[0.6875rem] px-1.5 border max-w-[9rem]`, `gap-1`). */
export const CHIP = { fontPx: 11, padding: 14, max: 144, gap: 4 } as const

/**
 * How many of the chips fit in `available` px, keeping room for the "+N" of the hidden ones. At least one chip is
 * shown: in a column narrower than the first chip it truncates. `more(n)` is the width of the "+n" label.
 */
export function fitChips(widths: readonly number[], available: number, more: (hidden: number) => number): number {
  let used = 0
  for (let i = 0; i < widths.length; i++) {
    const end = used + (i > 0 ? CHIP.gap : 0) + widths[i]
    const hidden = widths.length - i - 1
    if (end + (hidden > 0 ? CHIP.gap + more(hidden) : 0) > available) return Math.max(1, i)
    used = end
  }
  return widths.length
}

let context: OffscreenCanvasRenderingContext2D | null | undefined
const widths = new Map<string, number>()

/** Text width in the list's chip font. Real metrics where the browser offers a canvas; an estimate elsewhere (jsdom). */
function textWidth(text: string): number {
  if (context === undefined) {
    context = typeof OffscreenCanvas === "undefined" ? null : new OffscreenCanvas(0, 0).getContext("2d")
    if (context) context.font = `${CHIP.fontPx}px ${getComputedStyle(document.body).fontFamily}`
  }
  let width = widths.get(text)
  if (width === undefined) {
    width = context ? context.measureText(text).width : estimateWidth(text, CHIP.fontPx)
    widths.set(text, width)
  }
  return width
}

/** A chip's rendered width: its text plus padding and border, capped where the chip truncates. */
export const chipWidth = (text: string): number => Math.min(CHIP.max, Math.ceil(textWidth(text)) + CHIP.padding)

/** The "+N" label's width. */
export const moreWidth = (hidden: number): number => Math.ceil(textWidth(`+${hidden}`))
