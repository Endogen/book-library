import { describe, expect, it } from "vitest"
import { BASE_GAP, EYE_Y, PERSPECTIVE, REST_DEPTH_MAX, boardShape, faceShade, gapBetween, projectedWidth, restDepth, viewAngle, viewFace } from "./faces"

const VP = 600

describe("viewFace", () => {
  it("shows the cover board of books left of the vanishing point, and the back board of books right of it", () => {
    expect(viewFace(100, 40, VP)).toMatchObject({ side: "cover", distance: VP - 140 })
    expect(viewFace(900, 40, VP)).toMatchObject({ side: "back", distance: 900 - VP })
  })

  it("shows neither side for a book the vanishing point passes through", () => {
    expect(viewFace(590, 40, VP).side).toBeNull()
    expect(viewFace(570, 40, VP).side).toBeNull()
  })

  it("mirrors left and right around the vanishing point", () => {
    const left = viewFace(VP - 300 - 30, 30, VP)
    const right = viewFace(VP + 300, 30, VP)
    expect(left.distance).toBe(right.distance)
    expect(left.side).not.toBe(right.side)
  })
})

describe("projectedWidth", () => {
  it("is zero in the middle and widens with distance from the centre", () => {
    expect(projectedWidth(0, 200)).toBe(0)
    const near = projectedWidth(100, 200)
    const far = projectedWidth(500, 200)
    expect(near).toBeGreaterThan(0)
    expect(far).toBeGreaterThan(near * 4)
  })

  it("matches the CSS perspective: the far edge of the board is pulled toward the centre by d*s/(P+s)", () => {
    expect(projectedWidth(500, 200, 2000)).toBeCloseTo((500 * 200) / 2200, 6)
    expect(projectedWidth(500, 200)).toBeCloseTo((500 * 200) / (PERSPECTIVE + 200), 6)
  })

  it("grows with how deep the book is and shrinks with a more distant viewer", () => {
    expect(projectedWidth(400, 260)).toBeGreaterThan(projectedWidth(400, 130))
    expect(projectedWidth(400, 200, 4000)).toBeLessThan(projectedWidth(400, 200, 1000))
  })
})

describe("viewAngle", () => {
  it("is the angle between the line of sight and the book's front: 0 in the middle, wider outwards", () => {
    expect(viewAngle(0)).toBe(0)
    expect(viewAngle(700)).toBeGreaterThan(viewAngle(200))
    expect(viewAngle(PERSPECTIVE)).toBeCloseTo(45, 6)
  })
})

describe("gapBetween", () => {
  it("leaves the base gap in the middle of the shelf", () => {
    expect(gapBetween(VP, VP, 200, 1.7)).toBe(BASE_GAP)
    expect(gapBetween(VP - 10, VP, 200, 1.7)).toBe(BASE_GAP)
  })

  it("opens up toward the ends so the cover or back board shows in the gap", () => {
    const gaps = [50, 150, 300, 450].map((d) => gapBetween(VP - d, VP, 200, 1.7))
    gaps.slice(1).forEach((g, i) => expect(g).toBeGreaterThanOrEqual(gaps[i]))
    expect(gaps[3]).toBeGreaterThan(gaps[0] + 8)
  })

  it("is symmetric left and right of the centre", () => {
    expect(gapBetween(VP - 320, VP, 200, 1.7)).toBe(gapBetween(VP + 320, VP, 200, 1.7))
  })

  it("never shows more of the board than exists, and never grows without bound", () => {
    for (const d of [20, 100, 300, 800, 3000]) {
      const gap = gapBetween(VP - d, VP, 200, 1.7)
      expect(gap).toBeLessThanOrEqual(Math.max(BASE_GAP, projectedWidth(d, 200)))
      expect(gap).toBeLessThanOrEqual(36)
    }
  })

  it("scales down with the book scale on phones", () => {
    expect(gapBetween(VP - 500, VP, 100, 0.85)).toBeLessThan(gapBetween(VP - 500, VP, 200, 1.7))
  })
})

describe("faceShade", () => {
  it("darkens the board the more edge-on it is seen, between 0 and 1", () => {
    expect(faceShade(0)).toBe(0)
    expect(faceShade(5)).toBeGreaterThan(0)
    expect(faceShade(25)).toBeGreaterThan(faceShade(5))
    expect(faceShade(89)).toBeLessThanOrEqual(1)
  })
})

describe("boardShape", () => {
  it("has no board in the middle of the shelf", () => {
    expect(boardShape(0, 300, 6)).toBeNull()
    expect(boardShape(3, 300, 6)).toBeNull()
  })

  it("is as wide as the gap it shows in (plus a pixel under the neighbour)", () => {
    expect(boardShape(600, 300, 12)!.width).toBe(13)
  })

  it("is never wider than the board really projects, so near the middle it is thin or absent instead of spiking", () => {
    expect(boardShape(20, 300, 12)).toBeNull()
    expect(boardShape(100, 300, 12)!.width).toBe(Math.floor(projectedWidth(100, REST_DEPTH_MAX)))
    for (const d of [30, 45, 60, 90, 150, 300, 600, 1200]) {
      const shape = boardShape(d, 400, 14)
      if (!shape) continue
      expect(shape.width).toBeLessThanOrEqual(projectedWidth(d, REST_DEPTH_MAX))
      // the strip never climbs far above the book: the edges run to a vanishing point at most half a book height up
      expect(-shape.top).toBeLessThanOrEqual(0.5 * 400 * (REST_DEPTH_MAX / (PERSPECTIVE + REST_DEPTH_MAX)) + 0.01)
      expect(shape.height).toBeLessThan(400 * 1.03)
    }
  })

  it("uses a shallower box for a thin-gap book than for a deep one only up to the resting depth", () => {
    expect(restDepth(80)).toBe(80)
    expect(restDepth(400)).toBe(REST_DEPTH_MAX)
    // a deep atlas gets no wider a board than a book of the resting depth
    expect(boardShape(500, 300, 20, "cover", 440)!.width).toBe(boardShape(500, 300, 20, "cover", REST_DEPTH_MAX)!.width)
  })

  it("draws the edges along the lines to the vanishing point, so the far edge rises toward the eye", () => {
    const shape = boardShape(600, 300, 12)!
    const rise = (EYE_Y * 300 * shape.width) / 600
    expect(shape.top).toBeCloseTo(rise, 6)
    expect(shape.top).toBeLessThan(0)
    expect(shape.height).toBeCloseTo(300 - rise, 6)
    // near edge is the full spine height; the far edge is shorter (perspective) and higher
    const [nearTop, farTop, farBottom, nearBottom] = shape.polygon.match(/-?\d+(\.\d+)?px -?\d+(\.\d+)?px/g)!.map((p) => p.split(" ").map(parseFloat))
    expect(nearBottom[1] - nearTop[1]).toBeCloseTo(300, 0)
    expect(farBottom[1] - farTop[1]).toBeLessThan(300)
    expect(farTop[1]).toBe(0)
    expect(farBottom[1]).toBeLessThan(nearBottom[1])
  })

  it("is seen at a flatter angle the farther out the book stands", () => {
    expect(Math.abs(boardShape(200, 300, 12)!.skew)).toBeGreaterThan(Math.abs(boardShape(800, 300, 12)!.skew))
  })
})
