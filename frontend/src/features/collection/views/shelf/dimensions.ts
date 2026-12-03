import type { BookSummary } from "@/lib/api/schemas"
import { hashString } from "@/lib/book-visuals"

/**
 * How big a book stands on the shelf. One px-per-mm scale serves the whole shelf (the packer picks it from the container
 * width, see `scaleForWidth`), so a 240 mm hardcover really is 1.6x a 150 mm pocket book and a thick tome really is wider
 * than a slim paperback. Axes the owner has not measured are estimated (and flagged) so the shelf never has holes.
 *
 * Pure, no DOM: unit tested.
 */

/** Tallest book drawn: a 300 mm folio fits unclamped, anything taller is a typo and is cut to this. */
export const MAX_HEIGHT_MM = 320
const MIN_HEIGHT_MM = 60
const MIN_WIDTH_MM = 40
const MAX_WIDTH_MM = 260
const MIN_THICKNESS_MM = 3
const MAX_THICKNESS_MM = 120
/** Rendered spine width bounds (px): enough room for a title, and a tome never swallows a shelf. */
export const MIN_SPINE_PX = 14
export const MAX_SPINE_PX = 150

/* Estimates, used per axis when the measurement is missing. */
const DEFAULT_HEIGHT_MM = 210
const HEIGHT_BY_BINDING_MM: Partial<Record<NonNullable<BookSummary["binding"]>, number>> = { hardcover: 235, paperback: 198 }
/** Paper per page, plus the two cover boards. */
const MM_PER_PAGE = 0.06
const BOARDS_MM = 4
const ESTIMATED_THICKNESS_RANGE_MM = [8, 90] as const
const UNKNOWN_PAGES_THICKNESS_MM = 24
/** Cover width as a share of cover height: most books are about 2:3. */
const WIDTH_TO_HEIGHT = 0.65
/** Estimated heights vary +/-4% (stable per book) so a shelf of unmeasured books does not look machine-cut. */
const JITTER_STEPS = 9
const JITTER_PER_STEP = 0.01

type ShelfBook = Pick<BookSummary, "id" | "dimensions" | "page_count" | "binding">

export interface Axes<T> {
  height: T
  width: T
  thickness: T
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

function estimatedThicknessMm(pages: number | null): number {
  if (!pages) return UNKNOWN_PAGES_THICKNESS_MM
  return clamp(pages * MM_PER_PAGE + BOARDS_MM, ...ESTIMATED_THICKNESS_RANGE_MM)
}

function estimatedHeightMm(binding: BookSummary["binding"]): number {
  return (binding ? HEIGHT_BY_BINDING_MM[binding] : undefined) ?? DEFAULT_HEIGHT_MM
}

/** Millimetres per axis (measured where known, estimated otherwise) and which axes are estimates. */
export function estimateMm(book: Pick<ShelfBook, "dimensions" | "page_count" | "binding">): Axes<number> & { estimated: Axes<boolean> } {
  const dims = book.dimensions
  const height = dims?.height_mm ?? estimatedHeightMm(book.binding)
  return {
    height,
    width: dims?.width_mm ?? height * WIDTH_TO_HEIGHT,
    thickness: dims?.thickness_mm ?? estimatedThicknessMm(book.page_count),
    estimated: { height: dims?.height_mm == null, width: dims?.width_mm == null, thickness: dims?.thickness_mm == null },
  }
}

export interface ShelfSize {
  /** Spine height (px). */
  height: number
  /** Spine width (px), from the thickness. */
  width: number
  /** Cover width (px), from the width: the depth of the 3D box seen from the side. */
  depth: number
  estimated: Axes<boolean>
}

function jitter(id: string): number {
  return 1 + ((hashString(id) % JITTER_STEPS) - Math.floor(JITTER_STEPS / 2)) * JITTER_PER_STEP
}

/** Rendered size (px) of a book at `pxPerMm`. */
export function shelfSize(book: ShelfBook, pxPerMm: number): ShelfSize {
  const mm = estimateMm(book)
  const heightMm = clamp(mm.estimated.height ? mm.height * jitter(book.id) : mm.height, MIN_HEIGHT_MM, MAX_HEIGHT_MM)
  return {
    height: Math.round(heightMm * pxPerMm),
    width: clamp(Math.round(clamp(mm.thickness, MIN_THICKNESS_MM, MAX_THICKNESS_MM) * pxPerMm), MIN_SPINE_PX, MAX_SPINE_PX),
    depth: Math.round(clamp(mm.width, MIN_WIDTH_MM, MAX_WIDTH_MM) * pxPerMm),
    estimated: mm.estimated,
  }
}
