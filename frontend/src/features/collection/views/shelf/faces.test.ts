import { describe, expect, it } from "vitest"
import { BASE_GAP, PERSPECTIVE, REST_DEPTH_MAX, faceShade, gapBetween, projectedWidth, restDepth, viewAngle, viewFace } from "./faces"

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

describe("restDepth", () => {
  it("cuts a resting book's box at REST_DEPTH_MAX and leaves shallower books alone", () => {
    expect(restDepth(80)).toBe(80)
    expect(restDepth(400)).toBe(REST_DEPTH_MAX)
  })
})
