import { describe, expect, it } from "vitest"
import { DEFAULT_QUAD, flattenedSize, homography, isConvex, mapPoint, toPixels, warp, type Quad } from "./perspective"

const rect = (w: number, h: number): Quad => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
]

/** A skewed cover as a photo shows it: wider at the bottom, leaning right. */
const SKEWED: Quad = [
  { x: 30, y: 10 },
  { x: 70, y: 14 },
  { x: 90, y: 95 },
  { x: 8, y: 88 },
]

describe("homography", () => {
  it("maps each corner of the rectangle onto the matching corner of the quad", () => {
    const target = rect(40, 60)
    const h = homography(target, SKEWED)
    target.forEach((corner, i) => {
      const p = mapPoint(h, corner)
      expect(p.x).toBeCloseTo(SKEWED[i].x, 6)
      expect(p.y).toBeCloseTo(SKEWED[i].y, 6)
    })
  })

  it("is the identity between equal quads, and keeps straight lines straight", () => {
    const same = homography(SKEWED, SKEWED)
    expect(mapPoint(same, { x: 50, y: 50 })).toEqual({ x: expect.closeTo(50, 6), y: expect.closeTo(50, 6) })
    const h = homography(rect(1, 1), SKEWED)
    // the middle of the rectangle's top edge lands on the line between the quad's top corners
    const mid = mapPoint(h, { x: 0.5, y: 0 })
    const cross = (SKEWED[1].x - SKEWED[0].x) * (mid.y - SKEWED[0].y) - (SKEWED[1].y - SKEWED[0].y) * (mid.x - SKEWED[0].x)
    expect(cross).toBeCloseTo(0, 6)
  })
})

describe("the flattened picture", () => {
  it("is as wide as the longer of top and bottom, as tall as the longer side", () => {
    expect(flattenedSize(rect(300, 450))).toEqual({ width: 300, height: 450 })
    const size = flattenedSize(SKEWED)
    expect(size.width).toBe(Math.round(Math.hypot(82, 7))) // bottom edge is the longer one
    expect(size.height).toBe(Math.round(Math.hypot(20, 81)))
  })

  it("only accepts four corners that make a convex shape in order", () => {
    expect(isConvex(SKEWED)).toBe(true)
    expect(isConvex(DEFAULT_QUAD)).toBe(true)
    const crossed: Quad = [SKEWED[0], SKEWED[2], SKEWED[1], SKEWED[3]]
    expect(isConvex(crossed)).toBe(false)
    const flat: Quad = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 1 }]
    expect(isConvex(flat)).toBe(false)
  })

  it("turns corners given as fractions of the picture into pixels", () => {
    expect(toPixels(DEFAULT_QUAD, { width: 200, height: 100 })[2]).toEqual({ x: 200 * DEFAULT_QUAD[2].x, y: 100 * DEFAULT_QUAD[2].y })
  })
})

/** A 100x100 grey photo with a red quad (the cover) painted on it. */
function photo(quad: Quad) {
  const width = 100
  const height = 100
  const data = new Uint8ClampedArray(width * height * 4)
  const inside = (x: number, y: number) =>
    quad.every((a, i) => {
      const b = quad[(i + 1) % 4]
      return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0
    })
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const red = inside(x + 0.5, y + 0.5)
      data.set(red ? [220, 20, 20, 255] : [128, 128, 128, 255], (y * width + x) * 4)
    }
  }
  return { data, width, height }
}

describe("warp", () => {
  it("flattens the cover inside the corners into the whole output", () => {
    const out = warp(photo(SKEWED), SKEWED, { width: 40, height: 60 })
    expect(out.width).toBe(40)
    expect(out.height).toBe(60)
    let red = 0
    for (let i = 0; i < out.data.length; i += 4) if (out.data[i] > 180 && out.data[i + 1] < 80) red++
    // edge pixels blend with the background; everything else is cover
    expect(red / (40 * 60)).toBeGreaterThan(0.93)
    expect(Array.from(out.data.slice((30 * 40 + 20) * 4, (30 * 40 + 20) * 4 + 4))).toEqual([220, 20, 20, 255])
  })

  it("copies an unskewed picture pixel for pixel", () => {
    const source = photo(rect(100, 100))
    const out = warp(source, rect(100, 100), { width: 100, height: 100 })
    expect(out.data).toEqual(source.data)
  })
})
