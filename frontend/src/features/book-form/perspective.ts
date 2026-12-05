/**
 * Straightening a photographed cover: the four corners of the cover in the photo (a quad) are mapped onto a
 * rectangle by a homography, and every output pixel is looked up in the photo (inverse mapping, bilinear).
 * Pure, so it runs in tests without a canvas; `image-ops.ts` feeds it canvas pixels.
 */

export interface Point {
  x: number
  y: number
}

/** Corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = readonly [Point, Point, Point, Point]

export interface Pixels {
  data: Uint8ClampedArray<ArrayBuffer>
  width: number
  height: number
}

/** Where the handles start: a little inside the picture, so all four are easy to grab. */
const INSET = 0.06
export const DEFAULT_QUAD: Quad = [
  { x: INSET, y: INSET },
  { x: 1 - INSET, y: INSET },
  { x: 1 - INSET, y: 1 - INSET },
  { x: INSET, y: 1 - INSET },
]

export const CORNER_NAMES = ["Top-left", "Top-right", "Bottom-right", "Bottom-left"] as const

/** Corners given as fractions of the picture (0..1) in pixels of a picture of `size`. */
export function toPixels(quad: Quad, size: { width: number; height: number }): Quad {
  return quad.map((p) => ({
    x: p.x * size.width,
    y: p.y * size.height,
  })) as unknown as Quad
}

/** Solves `a x = b` (n x n) by Gaussian elimination with partial pivoting. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length
  const m = a.map((row, i) => [...row, b[i]])
  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r
    if (Math.abs(m[pivot][col]) < 1e-12) throw new Error("The corners do not span an area")
    ;[m[col], m[pivot]] = [m[pivot], m[col]]
    for (let r = 0; r < n; r++) {
      if (r === col) continue
      const f = m[r][col] / m[col][col]
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c]
    }
  }
  return m.map((row, i) => row[n] / row[i])
}

/** The 3x3 projective map (row-major, last entry 1) that sends each corner of `from` onto the same corner of `to`. */
export function homography(from: Quad, to: Quad): number[] {
  const rows: number[][] = []
  const rhs: number[] = []
  from.forEach(({ x, y }, i) => {
    const { x: u, y: v } = to[i]
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
    rhs.push(u)
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y])
    rhs.push(v)
  })
  return [...solve(rows, rhs), 1]
}

export function mapPoint(h: readonly number[], { x, y }: Point): Point {
  const w = h[6] * x + h[7] * y + h[8]
  return {
    x: (h[0] * x + h[1] * y + h[2]) / w,
    y: (h[3] * x + h[4] * y + h[5]) / w,
  }
}

const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)

/**
 * Size of the flattened cover: as wide as the longer of its top and bottom edges, as tall as the longer side. The
 * true proportions cannot be known from one photo; the shape buttons (2:3 ...) correct them afterwards.
 */
export function flattenedSize(quad: Quad): { width: number; height: number } {
  const [tl, tr, br, bl] = quad
  return {
    width: Math.max(1, Math.round(Math.max(distance(tl, tr), distance(bl, br)))),
    height: Math.max(1, Math.round(Math.max(distance(tl, bl), distance(tr, br)))),
  }
}

/** True when the corners, in order, go round a convex shape clockwise on screen (no crossing, no fold). */
export function isConvex(quad: Quad): boolean {
  return quad.every((a, i) => {
    const b = quad[(i + 1) % 4]
    const c = quad[(i + 2) % 4]
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 1e-9
  })
}

/** Bilinear sample of `src` at (x, y) in pixel-centre coordinates, clamped to the picture, into `out` at `at`. */
function sample(src: Pixels, x: number, y: number, out: Uint8ClampedArray<ArrayBuffer>, at: number) {
  const fx = Math.min(Math.max(x, 0), src.width - 1)
  const fy = Math.min(Math.max(y, 0), src.height - 1)
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const x1 = Math.min(x0 + 1, src.width - 1)
  const y1 = Math.min(y0 + 1, src.height - 1)
  const wx = fx - x0
  const wy = fy - y0
  const i00 = (y0 * src.width + x0) * 4
  const i10 = (y0 * src.width + x1) * 4
  const i01 = (y1 * src.width + x0) * 4
  const i11 = (y1 * src.width + x1) * 4
  const d = src.data
  for (let c = 0; c < 4; c++) {
    const top = d[i00 + c] + (d[i10 + c] - d[i00 + c]) * wx
    const bottom = d[i01 + c] + (d[i11 + c] - d[i01 + c]) * wx
    out[at + c] = top + (bottom - top) * wy
  }
}

/** The part of `src` inside `quad` (pixels of `src`) flattened into a picture of `size`. */
export function warp(src: Pixels, quad: Quad, size: { width: number; height: number }): Pixels {
  const target: Quad = [
    { x: 0, y: 0 },
    { x: size.width, y: 0 },
    { x: size.width, y: size.height },
    { x: 0, y: size.height },
  ]
  const h = homography(target, quad)
  const data = new Uint8ClampedArray(size.width * size.height * 4)
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      const p = mapPoint(h, { x: x + 0.5, y: y + 0.5 })
      sample(src, p.x - 0.5, p.y - 0.5, data, (y * size.width + x) * 4)
    }
  }
  return { data, width: size.width, height: size.height }
}
