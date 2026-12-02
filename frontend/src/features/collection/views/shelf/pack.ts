import type { BookSummary } from "@/lib/api/schemas"
import { hashString, spineMetrics } from "@/lib/book-visuals"
import type { BookGroup } from "../grouping"
import { BASE_GAP, gapBetween } from "./faces"

export const MIN_SPINE_WIDTH = 16
const MAX_SPINE_WIDTH = 96
/** Space above the tallest book: room for the brass plate and the peek card. */
export const HEADROOM = 84
/** The shelf board's front face, below the books. */
export const BOARD = 36
const WALL = 18
const LEAN_DEGREES = 7

export interface ShelfItem {
  book: BookSummary
  x: number
  width: number
  height: number
  /** Book depth in px (cover width): drives the 3D box. */
  depth: number
  /** Degrees of lean; only the last book of a group may lean (against a bookend). */
  lean: number
}

export interface ShelfRow {
  key: string
  items: ShelfItem[]
  /** Tallest book. */
  height: number
  /** Horizontal inset (the cabinet side walls). */
  inset: number
  /** First shelf of a group: shows the brass label plate. */
  label?: string
  /** Last shelf of a group with room left: draws a bookend. */
  bookend: boolean
}

export interface PackOptions {
  /** Container width in px. */
  width: number
  /** Pixels per millimetre. */
  scale: number
}

/** Container width -> px/mm: phones show smaller books, big monitors never get cartoonish. */
export function scaleForWidth(width: number): number {
  return Math.min(1.7, Math.max(0.85, width / 620))
}

const DEPTH_FALLBACK_MM = 135

/** Spine box for one book: width from thickness, height from height_mm with a stable +/-4% natural jitter. */
export function shelfItemSize(book: BookSummary, scale: number): { width: number; height: number; depth: number } {
  const { width, height } = spineMetrics(book, scale)
  const jitter = 1 + ((hashString(book.id) % 9) - 4) / 100
  const depthMm = book.dimensions?.width_mm ?? DEPTH_FALLBACK_MM
  return {
    width: Math.min(MAX_SPINE_WIDTH, Math.max(MIN_SPINE_WIDTH, width)),
    height: Math.round(height * jitter),
    depth: Math.round(depthMm * scale),
  }
}

/** Total vertical space a shelf occupies, board included. */
export function rowHeight(row: Pick<ShelfRow, "height">): number {
  return HEADROOM + row.height + BOARD
}

function leanFootprint(height: number): number {
  return Math.ceil(height * Math.sin((LEAN_DEGREES * Math.PI) / 180))
}

type Size = ReturnType<typeof shelfItemSize>

/** Room to leave after a book that ends at `edge` before `next` starts: wide enough for the board that shows there. */
function gapAfter(prev: { x: number; width: number; depth: number }, next: Size, opts: PackOptions): number {
  const edge = prev.x + prev.width
  const vp = opts.width / 2
  const owner = edge <= vp ? prev : next
  return gapBetween(edge, vp, owner.depth, opts.scale)
}

/**
 * Lays a group's books out left to right, breaking into shelves greedily. The gaps are not constant: they open up
 * toward the ends of the shelf so the cover board (left half) or back board (right half) of each book shows between spines.
 */
function layOut(books: BookSummary[], opts: PackOptions, inset: number): ShelfItem[][] {
  const limit = opts.width - inset
  const rows: ShelfItem[][] = []
  let row: ShelfItem[] = []
  for (const book of books) {
    const size = shelfItemSize(book, opts.scale)
    const prev = row[row.length - 1]
    let x = prev ? prev.x + prev.width + gapAfter(prev, size, opts) : inset
    if (prev && x + size.width > limit) {
      rows.push(row)
      row = []
      x = inset
    }
    row.push({ book, x, ...size, lean: 0 })
  }
  if (row.length) rows.push(row)
  return rows
}

/** The last shelf of a group: maybe lean the final book, maybe stand a bookend in the leftover space. */
function finishLastRow(row: ShelfRow, opts: PackOptions): ShelfRow {
  const last = row.items[row.items.length - 1]
  const slack = opts.width - row.inset - (last.x + last.width)
  const footprint = leanFootprint(last.height)
  const canLean = row.items.length > 3 && slack >= footprint + BASE_GAP * 2 && hashString(last.book.id) % 3 === 0
  if (canLean) last.lean = LEAN_DEGREES
  const bookendRoom = slack - (canLean ? footprint : 0)
  return { ...row, bookend: bookendRoom >= 56 }
}

/**
 * Lays groups of books out as shelves. Pure: the view feeds it the container width and
 * scale and renders the rows; the virtualiser sizes them with `rowHeight`.
 */
export function packShelves(groups: readonly BookGroup[], opts: PackOptions): ShelfRow[] {
  const inset = Math.min(WALL, Math.round(opts.width * 0.04))
  return groups.flatMap((group) => {
    const rows = layOut(group.books, opts, inset).map<ShelfRow>((items, index) => {
      return {
        key: `${group.key}:${index}`,
        items,
        height: Math.max(...items.map((i) => i.height)),
        inset,
        label: index === 0 && group.label ? group.label : undefined,
        bookend: false,
      }
    })
    if (rows.length > 0) rows[rows.length - 1] = finishLastRow(rows[rows.length - 1], opts)
    return rows
  })
}

const NUDGE_REACH = 2
const NUDGE_PX = 12

/** Horizontal push (px) for a book at `index` when `active` is pulled out: neighbours step aside, fading over two books. */
export function neighbourShift(index: number, active: number | null): number {
  if (active === null || index === active) return 0
  const distance = Math.abs(index - active)
  if (distance > NUDGE_REACH) return 0
  const strength = (NUDGE_REACH + 1 - distance) / NUDGE_REACH
  return Math.sign(index - active) * Math.round(NUDGE_PX * strength)
}

/** How far a pulled-out book swings to the right (its cover comes into view). */
const REVEAL = 0.5

/** Horizontal correction (px, <= 0) that keeps a pulled-out book's cover inside the cabinet at the right end of a shelf. */
export function pullOutShift(item: Pick<ShelfItem, "x" | "width" | "depth">, rowWidth: number, inset: number): number {
  const overflow = item.x + item.width + item.depth * REVEAL - (rowWidth - inset)
  return overflow > 0 ? -Math.round(overflow) : 0
}
