import { describe, expect, it } from "vitest"
import { NO_EDIT, cropRect, fitWithin, isUnedited, nextRotation, plan, rotatedSize } from "./image-ops"
import type { Quad } from "./perspective"

describe("image ops", () => {
  it("keeps the whole image without a ratio", () => {
    expect(cropRect({ width: 800, height: 600 }, null)).toEqual({ x: 0, y: 0, width: 800, height: 600 })
  })
  it("crops a landscape image to a centred 2:3 portrait", () => {
    const r = cropRect({ width: 1200, height: 900 }, 2 / 3)
    expect(r.height).toBe(900)
    expect(r.width).toBeCloseTo(600)
    expect(r.x).toBeCloseTo(300)
    expect(r.y).toBe(0)
  })
  it("crops a tall image to a square, and pans to the edges", () => {
    const size = { width: 600, height: 1000 }
    expect(cropRect(size, 1)).toMatchObject({ width: 600, height: 600, y: 200 })
    expect(cropRect(size, 1, { x: 0, y: -1 }).y).toBe(0)
    expect(cropRect(size, 1, { x: 0, y: 1 }).y).toBe(400)
    expect(cropRect(size, 1, { x: 0, y: 9 }).y).toBe(400)
  })
  it("rotates sizes and cycles rotation", () => {
    expect(rotatedSize({ width: 100, height: 50 }, 90)).toEqual({ width: 50, height: 100 })
    expect(nextRotation(270, 1)).toBe(0)
    expect(nextRotation(0, -1)).toBe(270)
  })
  it("never upsizes and caps the longest side", () => {
    expect(fitWithin({ width: 800, height: 400 }, 1600)).toEqual({ width: 800, height: 400 })
    expect(fitWithin({ width: 4000, height: 3000 }, 1600)).toEqual({ width: 1600, height: 1200 })
  })
  it("plans a rotate + crop edit", () => {
    const p = plan({ width: 4000, height: 3000 }, { rotation: 90, ratio: "book", pan: { x: 0, y: 0 }, corners: null })
    expect(p.rotated).toEqual({ width: 3000, height: 4000 })
    expect(p.crop.width / p.crop.height).toBeCloseTo(2 / 3)
    expect(Math.max(p.output.width, p.output.height)).toBeLessThanOrEqual(1600)
  })

  it("flattens the cornered part first, then rotates and crops it", () => {
    // a cover photographed at an angle: the corners cut a 1000 x 1500 px cover out of a 4000 x 3000 photo
    const corners: Quad = [
      { x: 0.25, y: 0.25 },
      { x: 0.5, y: 0.25 },
      { x: 0.5, y: 0.75 },
      { x: 0.25, y: 0.75 },
    ]
    const p = plan({ width: 4000, height: 3000 }, { ...NO_EDIT, corners })
    expect(p.rotated).toEqual({ width: 1000, height: 1500 })
    expect(p.output).toEqual({ width: 1000, height: 1500 })
    const turned = plan({ width: 4000, height: 3000 }, { ...NO_EDIT, corners, rotation: 90 })
    expect(turned.rotated).toEqual({ width: 1500, height: 1000 })
  })
  it("counts straightening as an edit", () => {
    expect(isUnedited(NO_EDIT)).toBe(true)
    expect(isUnedited({ ...NO_EDIT, corners: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] })).toBe(false)
  })
})
