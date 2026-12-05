/**
 * A book as a box seen from any angle: the one place that knows where each face is.
 *
 * Box coordinates are the CSS ones of the book's own element: x to the right, y down, z toward the viewer. The spine
 * (front face) is the element's box at z = 0 and the book runs back to z = -depth. Each face is a rectangle in its own
 * local coordinates (u across, v down, like any element) placed by a frame (origin, u axis, v axis); its normal u x v
 * points out of the box, which is the side CSS draws (`backface-visibility: hidden` culls the other).
 *
 * Corners are numbered like an element's: c0 = (0,0), c1 = (w,0), c2 = (w,h), c3 = (0,h) in local px, so every face can
 * name the box corners it shares with the others (`SHARED`). The same frames give both renderings:
 *
 *  - solid: every face a real CSS 3D plane (`matrix3d` of its frame) inside a `preserve-3d` box. Used while a book moves.
 *  - flat: the faces projected here, in JS, exactly as the CSS perspective would, then drawn as 2D quads (`clip-path`)
 *    in the book's own layer. Used for resting books: no 3D layer per face (a real face per book cost ~30% frame time).
 *
 * At the resting pose both give the same corners, so a book switches between them without a visible step. Pure, no DOM.
 */

export type Vec2 = readonly [number, number]
export type Vec3 = readonly [number, number, number]
/** 4x4 matrix, column-major (the order of CSS `matrix3d()`). */
export type Mat4 = readonly number[]
export type Quad = readonly [Vec2, Vec2, Vec2, Vec2]

export interface BoxSize {
  width: number
  height: number
  depth: number
}

export type FaceName = "spine" | "top" | "cover" | "back"

/** The perspective the book is seen in: the CSS `perspective` and `perspective-origin` of its element (px, element coordinates). */
export interface Camera {
  perspective: number
  originX: number
  originY: number
}

interface Frame {
  origin: Vec3
  u: Vec3
  v: Vec3
  size: Vec2
}

/**
 * Where each face lies. The cover board is the book's right-hand face (spine-out, the front cover is on the right), its
 * u axis running from the hinge back into the shelf; the back board is the left-hand face, u running from the back of the
 * shelf to the hinge (seen from outside, the spine is on its right). The top face's v axis runs from the back to the spine.
 */
export function faceFrame(box: BoxSize, face: FaceName): Frame {
  const { width: w, height: h, depth: d } = box
  switch (face) {
    case "spine":
      return { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], size: [w, h] }
    case "top":
      return { origin: [0, 0, -d], u: [1, 0, 0], v: [0, 0, 1], size: [w, d] }
    case "cover":
      return { origin: [w, 0, 0], u: [0, 0, -1], v: [0, 1, 0], size: [d, h] }
    case "back":
      return { origin: [0, 0, -d], u: [0, 0, 1], v: [0, 1, 0], size: [d, h] }
  }
}

/** Box corner each face corner sits on: Front/Back, Top/Bottom, Left/Right. Equal names must project to equal points. */
export const SHARED: Record<FaceName, readonly [string, string, string, string]> = {
  spine: ["FTL", "FTR", "FBR", "FBL"],
  top: ["BTL", "BTR", "FTR", "FTL"],
  cover: ["FTR", "BTR", "BBR", "FBR"],
  back: ["BTL", "FTL", "FBL", "BBL"],
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]

/** The face's frame as a matrix: local (u, v, n) to box coordinates. Its CSS is `matrix3d` with `transform-origin: 0 0`. */
export function faceMatrix(box: BoxSize, face: FaceName): Mat4 {
  const { origin: o, u, v } = faceFrame(box, face)
  const n = cross(u, v)
  return [u[0], u[1], u[2], 0, v[0], v[1], v[2], 0, n[0], n[1], n[2], 0, o[0], o[1], o[2], 1]
}

export const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out: number[] = new Array(16).fill(0)
  for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) for (let k = 0; k < 4; k++) out[col * 4 + row] += a[k * 4 + row] * b[col * 4 + k]
  return out
}

/** Applies `m` to a point (w = 1); returns the homogeneous result divided through. */
export function apply(m: Mat4, p: Vec3): Vec3 {
  const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]
  const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]
  const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]
  return [x / w, y / w, z / w]
}

const fmt = (n: number) => +n.toFixed(6)

export function matrix3d(m: Mat4): string {
  return `matrix3d(${m.map(fmt).join(",")})`
}

/** The face's four corners in box coordinates, in corner order. */
export function faceCorners(box: BoxSize, face: FaceName): [Vec3, Vec3, Vec3, Vec3] {
  const m = faceMatrix(box, face)
  const [w, h] = faceFrame(box, face).size
  return [apply(m, [0, 0, 0]), apply(m, [w, 0, 0]), apply(m, [w, h, 0]), apply(m, [0, h, 0])]
}

/** Where CSS draws a point of the element's 3D space, given its parent's `perspective` and `perspective-origin`. */
export function project(p: Vec3, camera: Camera): Vec2 {
  const s = camera.perspective / (camera.perspective - p[2])
  return [camera.originX + (p[0] - camera.originX) * s, camera.originY + (p[1] - camera.originY) * s]
}

/** Whether the outside of a face turns toward the eye (CSS draws it; with `backface-visibility: hidden` it is culled otherwise). */
export function facesViewer(box: BoxSize, face: FaceName, camera: Camera, pose: Mat4 = IDENTITY): boolean {
  const [c0, c1, , c3] = faceCorners(box, face).map((c) => apply(pose, c))
  const normal = cross(sub(c1, c0), sub(c3, c0))
  return dot(normal, sub([camera.originX, camera.originY, camera.perspective], c0)) > 0
}

/** Signed area of a polygon in screen coordinates (y down): positive when its corners run clockwise on screen. */
export function signedArea(points: readonly Vec2[]): number {
  let a = 0
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]
    a += p[0] * q[1] - q[0] * p[1]
  })
  return a / 2
}

/** Convex hull (clockwise on screen) of a set of points. */
export function hull(points: readonly Vec2[]): Vec2[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const turn = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: Vec2[]) => {
    const out: Vec2[] = []
    for (const p of list) {
      while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], p) <= 1e-9) out.pop()
      out.push(p)
    }
    return out.slice(0, -1)
  }
  return [...half(pts), ...half([...pts].reverse())]
}

/** 2D affine map as CSS `matrix(a, b, c, d, e, f)`: (x, y) -> (a x + c y + e, b x + d y + f). */
export type Affine = readonly [number, number, number, number, number, number]

/** The affine map that sends the three local points onto the three screen points. */
export function affineFrom(local: readonly [Vec2, Vec2, Vec2], screen: readonly [Vec2, Vec2, Vec2]): Affine {
  const [l0, l1, l2] = local
  const [s0, s1, s2] = screen
  // M * [l1 - l0, l2 - l0] = [s1 - s0, s2 - s0]
  const ax = l1[0] - l0[0], ay = l1[1] - l0[1], bx = l2[0] - l0[0], by = l2[1] - l0[1]
  const det = ax * by - bx * ay
  const px = s1[0] - s0[0], py = s1[1] - s0[1], qx = s2[0] - s0[0], qy = s2[1] - s0[1]
  const a = (px * by - qx * ay) / det
  const c = (qx * ax - px * bx) / det
  const b = (py * by - qy * ay) / det
  const d = (qy * ax - py * bx) / det
  return [a, b, c, d, s0[0] - a * l0[0] - c * l0[1], s0[1] - b * l0[0] - d * l0[1]]
}

export function applyAffine(m: Affine, p: Vec2): Vec2 {
  return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]
}

export function invertAffine(m: Affine): Affine {
  const [a, b, c, d, e, f] = m
  const det = a * d - b * c
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

/** The edge of each face that meets the spine or the top (drawn exactly by the affine fit), as corner indices; the opposite edge is the far one. */
const ANCHOR: Record<FaceName, readonly [number, number, number, number]> = {
  // anchor i, anchor j, far k, far l
  spine: [0, 3, 1, 2],
  top: [3, 2, 0, 1],
  cover: [0, 3, 1, 2],
  back: [1, 2, 0, 3],
}

export interface FlatFace {
  name: FaceName
  /** Local size (px) of the face element: the full-depth face, whatever depth it is drawn at. */
  size: Vec2
  /** Projected corners (element coordinates of the book), in corner order. */
  quad: Quad
  /** The same corners in the face element's local coordinates (its clip polygon). */
  local: Quad
  /** CSS transform (with `transform-origin: 0 0`) that lays the face element over its quad. */
  transform: string
  /** CSS clip-path cutting the element to exactly the quad. */
  clip: string
}

const polygon = (pts: readonly Vec2[]) => `polygon(${pts.map(([x, y]) => `${fmt(x)}px ${fmt(y)}px`).join(", ")})`

/**
 * A face drawn flat: the element (its full-size art) is laid onto the projected quad by the affine map that is exact along
 * the edge the face shares with the spine or the top and through the middle of the far edge, then clipped to the exact
 * quad. The art is foreshortened by that affine fit (a projective map would need a 3D layer); the outline is exact.
 */
function flatFace(full: BoxSize, drawn: BoxSize, face: FaceName, camera: Camera): FlatFace {
  const size = faceFrame(full, face).size
  const quad = faceCorners(drawn, face).map((p) => project(p, camera)) as unknown as Quad
  const corners: Quad = [[0, 0], [size[0], 0], [size[0], size[1]], [0, size[1]]]
  const [i, j, k, l] = ANCHOR[face]
  const mid = (a: Vec2, b: Vec2): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const fit = affineFrom([corners[i], corners[j], mid(corners[k], corners[l])], [quad[i], quad[j], mid(quad[k], quad[l])])
  const back = invertAffine(fit)
  const local = quad.map((p) => applyAffine(back, p)) as unknown as Quad
  return { name: face, size, quad, local, transform: `matrix(${fit.map(fmt).join(",")})`, clip: polygon(local) }
}

export interface FlatBox {
  /** Faces turned toward the eye, in painting order (boards, top, spine last). */
  faces: FlatFace[]
  /** Outline of the whole box on screen (clockwise). */
  silhouette: Vec2[]
}

const PAINT_ORDER: FaceName[] = ["cover", "back", "top", "spine"]

/**
 * The book at rest, projected: the faces that turn toward the eye, each with its exact quad, and the outline of the box.
 * `depthScale` (0..1] draws the box that much shallower than `box.depth` (the art keeps its full-depth size, squeezed).
 */
export function flatBox(box: BoxSize, depthScale: number, camera: Camera): FlatBox {
  const drawn = { ...box, depth: box.depth * depthScale }
  const faces = PAINT_ORDER.filter((f) => facesViewer(drawn, f, camera)).map((f) => flatFace(box, drawn, f, camera))
  const all = (["spine", "top", "cover", "back"] as const).flatMap((f) => faceCorners(drawn, f).map((p) => project(p, camera)))
  return { faces, silhouette: hull(all) }
}

/** Polygon CSS for a silhouette, relative to its own bounding box, plus that box. */
export function silhouetteBox(points: readonly Vec2[]): { left: number; top: number; width: number; height: number; clip: string } {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top, clip: polygon(points.map(([x, y]) => [x - left, y - top])) }
}
