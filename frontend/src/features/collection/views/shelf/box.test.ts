import { describe, expect, it } from "vitest"
import {
  IDENTITY,
  SHARED,
  apply,
  applyAffine,
  faceCorners,
  faceFrame,
  faceMatrix,
  facesViewer,
  flatBox,
  hull,
  matrix3d,
  multiply,
  project,
  signedArea,
  silhouetteBox,
  type BoxSize,
  type Camera,
  type FaceName,
  type Mat4,
  type Vec2,
} from "./box"
import { EYE_Y, PERSPECTIVE, projectedWidth } from "./faces"

const FACES: FaceName[] = ["spine", "top", "cover", "back"]
const TOL = 1e-6

/** CSS transform functions as matrices (column-major, like `matrix3d`). */
const css = {
  translate: (x: number, y: number, z: number): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
  rotateY: (deg: number): Mat4 => {
    const a = (deg * Math.PI) / 180
    return [Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1]
  },
  rotateZ: (deg: number): Mat4 => {
    const a = (deg * Math.PI) / 180
    return [Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  },
  scaleZ: (k: number): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, k, 0, 0, 0, 0, 1],
}

interface Pose {
  x: number
  y: number
  z: number
  rotateY: number
  rotateZ: number
}

/** The pose the shelf animates `.cx-box` through (motion's order: translate, then rotateY, rotateZ) about `transform-origin`. */
function poseMatrix(p: Pose, origin: Vec2): Mat4 {
  const chain = [css.translate(origin[0], origin[1], 0), css.translate(p.x, p.y, p.z), css.rotateY(p.rotateY), css.rotateZ(p.rotateZ), css.translate(-origin[0], -origin[1], 0)]
  return chain.reduce((m, next) => multiply(m, next), IDENTITY)
}

/** Where the browser draws each corner of a solid face: pose * scaleZ(k) * matrix3d(face), then the parent's perspective. */
function solidCorners(full: BoxSize, k: number, face: FaceName, camera: Camera, pose: Mat4): Vec2[] {
  const m = multiply(multiply(pose, css.scaleZ(k)), faceMatrix(full, face))
  const [w, h] = faceFrame(full, face).size
  return ([[0, 0, 0], [w, 0, 0], [w, h, 0], [0, h, 0]] as const).map((c) => project(apply(m, c), camera))
}

/** Every box corner, as drawn by each face that has it: all of them must be the same point. */
function cornersByName(perFace: Partial<Record<FaceName, readonly Vec2[]>>): Map<string, Vec2[]> {
  const byName = new Map<string, Vec2[]>()
  for (const face of FACES) perFace[face]?.forEach((p, i) => byName.set(SHARED[face][i], [...(byName.get(SHARED[face][i]) ?? []), p]))
  return byName
}

function spread(points: Vec2[]): number {
  return Math.max(...points.flatMap((a) => points.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1]))))
}

const SIZES: BoxSize[] = [
  { width: 14, height: 170, depth: 95 },
  { width: 22, height: 280, depth: 190 },
  { width: 58, height: 400, depth: 300 },
  { width: 9, height: 120, depth: 60 },
]
/** Where the vanishing point is, relative to the book: far left, near left, through it, near right, far right (the book sits at 0..width). */
const ORIGIN_X = [-620, -45, 0.5, 30, 700]
const POSES: Pose[] = [
  { x: 0, y: 0, z: 0, rotateY: 0, rotateZ: 0 },
  { x: 0, y: 0, z: 0, rotateY: 0, rotateZ: 7 },
  { x: -12, y: -4, z: 40, rotateY: -9, rotateZ: 0 },
  { x: -31, y: -8, z: 110, rotateY: -26, rotateZ: 0 },
  { x: 4, y: -10, z: 70, rotateY: -17.3, rotateZ: 0 },
]

describe("face frames", () => {
  it("every face's normal points out of the box", () => {
    const box = SIZES[1]
    const centre = [box.width / 2, box.height / 2, -box.depth / 2] as const
    for (const face of FACES) {
      const m = faceMatrix(box, face)
      const normal = [m[8], m[9], m[10]]
      const [w, h] = faceFrame(box, face).size
      const middle = apply(m, [w / 2, h / 2, 0])
      const outward = normal[0] * (middle[0] - centre[0]) + normal[1] * (middle[1] - centre[1]) + normal[2] * (middle[2] - centre[2])
      expect(outward, face).toBeGreaterThan(0)
    }
  })

  it("the spine is the element itself, at z = 0", () => {
    expect(faceMatrix(SIZES[0], "spine")).toEqual(IDENTITY)
    expect(faceCorners(SIZES[0], "spine")).toEqual([[0, 0, 0], [14, 0, 0], [14, 170, 0], [0, 170, 0]])
  })

  it("names the right box corners: shared corners are the same 3D point on every face", () => {
    for (const box of SIZES) {
      const perFace = Object.fromEntries(FACES.map((f) => [f, faceCorners(box, f).map((p) => [p[0] + p[2] * 1e-3, p[1] + p[2] * 7e-4] as Vec2)]))
      for (const [name, points] of cornersByName(perFace)) expect(spread(points), name).toBeLessThan(TOL)
    }
  })

  it("prints matrix3d in CSS order", () => {
    expect(matrix3d(faceMatrix({ width: 10, height: 20, depth: 30 }, "cover"))).toBe("matrix3d(0,0,-1,0,0,1,0,0,1,0,0,0,10,0,0,1)")
    expect(matrix3d(faceMatrix({ width: 10, height: 20, depth: 30 }, "top"))).toBe("matrix3d(1,0,0,0,0,0,1,0,0,-1,0,0,0,0,-30,1)")
  })
})

describe("solid box: the faces meet at every angle the shelf uses", () => {
  it("shared corners coincide for every size, vanishing point, depth and pose (through the same CSS matrices the page uses)", () => {
    let checked = 0
    for (const box of SIZES)
      for (const ox of ORIGIN_X)
        for (const k of [0.4, 0.75, 1])
          for (const pose of POSES) {
            const camera: Camera = { perspective: PERSPECTIVE, originX: ox, originY: EYE_Y * box.height }
            const m = poseMatrix(pose, [box.width / 2, box.height])
            const perFace = Object.fromEntries(FACES.map((f) => [f, solidCorners(box, k, f, camera, m)]))
            for (const [name, points] of cornersByName(perFace)) {
              // the back corners at the bottom belong to one board only
              expect(points.length, name).toBeGreaterThanOrEqual(name.startsWith("BB") ? 1 : 2)
              expect(spread(points), `${name} ${JSON.stringify({ box, ox, k, pose })}`).toBeLessThan(1e-6)
              checked++
            }
          }
    expect(checked).toBeGreaterThan(2000)
  })

  it("culls exactly the faces the browser culls: a face is drawn when its projected corners keep their clockwise order", () => {
    for (const box of SIZES)
      for (const ox of ORIGIN_X)
        for (const pose of POSES) {
          const camera: Camera = { perspective: PERSPECTIVE, originX: ox, originY: EYE_Y * box.height }
          const m = poseMatrix(pose, [box.width / 2, box.height])
          for (const face of FACES) {
            const area = signedArea(solidCorners(box, 1, face, camera, m))
            if (Math.abs(area) < 1e-3) continue // edge-on
            expect(facesViewer(box, face, camera, m), `${face} ${ox} ${JSON.stringify(pose)}`).toBe(area > 0)
          }
        }
  })

  it("visible faces tile the silhouette: no hole, no overlap, at every pose", () => {
    for (const box of SIZES)
      for (const ox of ORIGIN_X)
        for (const pose of POSES) {
          const camera: Camera = { perspective: PERSPECTIVE, originX: ox, originY: EYE_Y * box.height }
          const m = poseMatrix(pose, [box.width / 2, box.height])
          const visible = FACES.filter((f) => facesViewer(box, f, camera, m)).map((f) => solidCorners(box, 1, f, camera, m))
          const all = FACES.flatMap((f) => solidCorners(box, 1, f, camera, m))
          const covered = visible.reduce((sum, quad) => sum + signedArea(quad), 0)
          expect(covered).toBeCloseTo(signedArea(hull(all)), 6)
        }
  })

  it("the far-right book swinging out turns its back board away smoothly: the board narrows on every step and is culled once edge-on", () => {
    const box = SIZES[1]
    const camera: Camera = { perspective: PERSPECTIVE, originX: -560, originY: EYE_Y * box.height }
    let last = Infinity
    let culled = false
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const m = poseMatrix({ x: 0, y: -8 * t, z: 110 * t, rotateY: -26 * t, rotateZ: 0 }, [box.width / 2, box.height])
      const quad = solidCorners(box, 1, "back", camera, m)
      const width = Math.max(...quad.map((p) => p[0])) - Math.min(...quad.map((p) => p[0]))
      if (!facesViewer(box, "back", camera, m)) culled = true
      else {
        expect(culled, "a culled board never comes back while the book keeps turning").toBe(false)
        expect(width).toBeLessThan(last + 1e-9)
        last = width
      }
    }
    expect(culled).toBe(true)
  })
})

describe("flat box (resting books)", () => {
  it("draws the same corners as the solid box at rest, for every resting depth: the switch between them is invisible", () => {
    for (const box of SIZES)
      for (const ox of ORIGIN_X)
        for (const k of [0.3, 0.6, 1]) {
          const camera: Camera = { perspective: PERSPECTIVE, originX: ox, originY: EYE_Y * box.height }
          for (const face of flatBox(box, k, camera).faces) {
            const solid = solidCorners(box, k, face.name, camera, IDENTITY)
            face.quad.forEach((p, i) => expect(spread([p, solid[i]]), `${face.name} c${i}`).toBeLessThan(1e-9))
          }
        }
  })

  it("lays each face element over its quad: the transform takes the clip polygon onto the exact projected corners", () => {
    const box = SIZES[2]
    const camera: Camera = { perspective: PERSPECTIVE, originX: 640, originY: EYE_Y * box.height }
    for (const face of flatBox(box, 0.4, camera).faces) {
      const m = face.transform.match(/matrix\((.*)\)/)![1].split(",").map(Number) as unknown as readonly [number, number, number, number, number, number]
      face.local.forEach((p, i) => {
        const back = applyAffine(m, p)
        expect(Math.hypot(back[0] - face.quad[i][0], back[1] - face.quad[i][1]), `${face.name} c${i}`).toBeLessThan(0.01)
      })
    }
  })

  it("keeps the edge shared with the spine exact in the art: the hinge of a board is the element's own edge", () => {
    const box = SIZES[1]
    const camera: Camera = { perspective: PERSPECTIVE, originX: 500, originY: EYE_Y * box.height }
    const cover = flatBox(box, 0.5, camera).faces.find((f) => f.name === "cover")!
    expect(cover.local[0][0]).toBeCloseTo(0, 6)
    expect(cover.local[0][1]).toBeCloseTo(0, 6)
    expect(cover.local[3][0]).toBeCloseTo(0, 6)
    expect(cover.local[3][1]).toBeCloseTo(box.height, 6)
  })

  it("shows the cover board left of the vanishing point, the back board right of it, neither when it passes through the book; spine and top always", () => {
    const box = SIZES[0]
    const names = (ox: number) => flatBox(box, 1, { perspective: PERSPECTIVE, originX: ox, originY: EYE_Y * box.height }).faces.map((f) => f.name)
    expect(names(400)).toEqual(["cover", "top", "spine"])
    expect(names(-400)).toEqual(["back", "top", "spine"])
    expect(names(box.width / 2)).toEqual(["top", "spine"])
  })

  it("draws a board as wide as it really projects, not cut to the gap beside it (a shorter or shifted neighbour must not reveal a hole)", () => {
    const box = { width: 20, height: 300, depth: 200 }
    const distance = 480
    const k = 0.6
    const camera: Camera = { perspective: PERSPECTIVE, originX: box.width + distance, originY: EYE_Y * box.height }
    const cover = flatBox(box, k, camera).faces.find((f) => f.name === "cover")!
    const xs = cover.quad.map((p) => p[0])
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(projectedWidth(distance, box.depth * k), 6)
  })

  it("its faces tile its silhouette at rest too, for every size and place on the shelf", () => {
    for (const box of SIZES)
      for (const ox of ORIGIN_X) {
        const flat = flatBox(box, 0.5, { perspective: PERSPECTIVE, originX: ox, originY: EYE_Y * box.height })
        const covered = flat.faces.reduce((sum, f) => sum + signedArea(f.quad), 0)
        expect(covered).toBeCloseTo(signedArea(flat.silhouette), 6)
        // every face is drawn clockwise, i.e. not mirrored
        for (const f of flat.faces) expect(signedArea(f.quad)).toBeGreaterThan(0)
      }
  })

  it("puts the silhouette element around its own outline", () => {
    const s = silhouetteBox([[2, -5], [30, 0], [30, 100], [2, 104]])
    expect(s).toMatchObject({ left: 2, top: -5, width: 28, height: 109 })
    expect(s.clip).toBe("polygon(0px 0px, 28px 5px, 28px 105px, 0px 109px)")
  })
})

describe("hull", () => {
  it("is clockwise on screen and drops inner points", () => {
    const h = hull([[0, 0], [10, 0], [10, 10], [0, 10], [5, 5], [5, 0]])
    expect(h).toHaveLength(4)
    expect(signedArea(h)).toBeCloseTo(100, 9)
  })
})
