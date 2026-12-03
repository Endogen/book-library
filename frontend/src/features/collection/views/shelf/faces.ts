/**
 * Geometry of the shelf as a scene. Every spine sits in its own CSS perspective whose vanishing point is the
 * horizontal middle of the shelf (`ShelfBook`), so each book is seen from the side it leans away from:
 *
 *  - left of the middle you look at a book's right-hand side, which for a spine-out book is its FRONT cover board;
 *  - right of the middle you see its left-hand side, the BACK cover board;
 *  - a book the vanishing point passes through is seen square-on and shows neither.
 *
 * A board's true projected width is `d * s / (P + s)` (d = distance of the book's edge from the vanishing point,
 * s = how deep the book is, P = perspective distance). A neighbour that stands nearer the middle hides everything
 * past the gap between the two spines, so the packer opens exactly that gap (`gapBetween`) and the board shows in it.
 * Pure functions, no DOM: unit tested.
 */

/** CSS `perspective` of every spine (px). */
export const PERSPECTIVE = 2000
/** Gap between two spines where no board shows (px). */
export const BASE_GAP = 2
/**
 * Deepest box a resting book draws (px): its top face and side board are cut off here. A real 400 px-deep atlas would swing a
 * slab of page edge tens of pixels toward the middle of the shelf; the pulled-out book still turns to its full depth.
 */
export const REST_DEPTH_MAX = 120

/** The depth (px) a resting book of `depth` px is drawn with. */
export function restDepth(depth: number): number {
  return Math.min(depth, REST_DEPTH_MAX)
}

export type BoardSide = "cover" | "back"

export interface FaceView {
  /** Which board turns toward the viewer; null when the book is seen square-on. */
  side: BoardSide | null
  /** Horizontal distance (px) from the vanishing point to the book's nearer edge; 0 for a book in the middle. */
  distance: number
}

/** Which board of the book at `x..x+width` is seen from a vanishing point at `vp`. */
export function viewFace(x: number, width: number, vp: number): FaceView {
  if (x + width <= vp) return { side: "cover", distance: vp - (x + width) }
  if (x >= vp) return { side: "back", distance: x - vp }
  return { side: null, distance: 0 }
}

/** On-screen width (px) of a board `depth` px deep whose near edge is `distance` px from the vanishing point. */
export function projectedWidth(distance: number, depth: number, perspective = PERSPECTIVE): number {
  return (Math.max(0, distance) * depth) / (perspective + depth)
}

/** Angle (degrees) between the line of sight and the book's front: 0 in the middle, wider toward the shelf ends. */
export function viewAngle(distance: number, perspective = PERSPECTIVE): number {
  return (Math.atan2(Math.max(0, distance), perspective) * 180) / Math.PI
}

/** How much of the true board is shown in the gap (the neighbour hides the rest): enough to read, not so much the shelf thins out. */
const SHOWN = 0.7
/** Widest gap at scale 1 (px). */
const MAX_GAP = 12

/**
 * Space to leave between two spines whose gap is `edge` px along the shelf (where the left spine ends), so the board of
 * the book that shows one (`ownerDepth` deep) is visible: grows with the distance from the middle, up to a cap.
 */
export function gapBetween(edge: number, vp: number, ownerDepth: number, scale: number): number {
  return gapForDistance(Math.abs(vp - edge), ownerDepth, scale)
}

function gapForDistance(distance: number, ownerDepth: number, scale: number): number {
  const wanted = projectedWidth(distance, restDepth(ownerDepth)) * SHOWN
  const cap = Math.max(BASE_GAP, Math.round(MAX_GAP * scale))
  return Math.max(BASE_GAP, Math.min(cap, Math.round(wanted)))
}

/** Height of the viewer's eye above the top of the books, as a multiple of the book's height (the perspective origin's y, negative = above). */
export const EYE_Y = -0.5

export interface BoardShape {
  /** Width (px) of the strip beside the spine. */
  width: number
  /** Where the strip's box starts, relative to the top of the spine (<= 0: the far edge rises toward the eye). */
  top: number
  /** Box height (px). */
  height: number
  /** `clip-path` polygon (box coordinates): the board as a trapezoid whose edges run to the vanishing point. */
  polygon: string
  /** Skew (degrees; the back strip mirrors the cover strip) that tilts the art along the board's centre line. */
  skew: number
}

/**
 * A resting book's board as a flat strip next to its spine, drawn into the spine's own layer (a real 3D face per book costs
 * a compositor layer each, which doubles the work of scrolling a shelf). Seen from `distance` px away, the board's top and
 * bottom edges leave the spine's corners along the lines to the vanishing point, so for a strip `width` px wide they rise by
 * `EYE_Y * h * width / distance` and `(EYE_Y - 1) * h * width / distance`; the clip-path cuts exactly that trapezoid.
 * The strip is never wider than the board really projects (`distance * s / (P + s)` for the resting depth `s`): a wider one
 * next to the middle of the shelf would have edges that climb steeply toward the vanishing point and spike above the book.
 * Returns null where there is no room for a board (the middle of the shelf).
 */
export function boardShape(distance: number, height: number, shown: number, side: BoardSide = "cover", depth = REST_DEPTH_MAX): BoardShape | null {
  const width = Math.min(Math.round(shown) + 1, Math.floor(projectedWidth(distance, restDepth(depth))))
  if (width < 2) return null
  const ratio = width / distance
  const topFar = EYE_Y * height * ratio
  const bottomFar = height + (EYE_Y * height - height) * ratio
  const box = height - topFar
  // the cover strip lies right of its spine (far edge to the right); the back strip left of it (mirrored)
  const x = (v: number) => (side === "cover" ? v : width - v)
  const pts = [
    [x(0), -topFar],
    [x(width), 0],
    [x(width), bottomFar - topFar],
    [x(0), box],
  ]
  return {
    width,
    top: topFar,
    height: box,
    polygon: `polygon(${pts.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(", ")})`,
    skew: ((side === "cover" ? 1 : -1) * (Math.atan(((EYE_Y - 0.5) * height) / distance) * 180)) / Math.PI,
  }
}

/** The gap the packer leaves where a book at `distance` shows its board (see `gapBetween`). */
export function shownWidth(distance: number, ownerDepth: number, scale: number): number {
  return gapForDistance(distance, ownerDepth, scale)
}

/** Darkening (0..1) of a board seen at `angle` degrees: the more edge-on, the more it falls into shadow. */
export function faceShade(angle: number): number {
  return Math.min(1, Math.max(0, angle / 60))
}
