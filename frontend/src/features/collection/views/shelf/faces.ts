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
  const wanted = projectedWidth(Math.abs(vp - edge), ownerDepth) * SHOWN
  const cap = Math.max(BASE_GAP, Math.round(MAX_GAP * scale))
  return Math.max(BASE_GAP, Math.min(cap, Math.round(wanted)))
}

/** Darkening (0..1) of a board seen at `angle` degrees: the more edge-on, the more it falls into shadow. */
export function faceShade(angle: number): number {
  return Math.min(1, Math.max(0, angle / 60))
}
