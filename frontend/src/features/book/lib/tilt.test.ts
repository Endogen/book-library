import { describe, expect, it } from "vitest"
import { REST, driftTilt, tiltFromPoint } from "./tilt"

const box = { left: 100, top: 200, width: 200, height: 300 }

describe("tiltFromPoint", () => {
  it("is flat in the middle", () => {
    expect(tiltFromPoint(box, 200, 350)).toEqual({ rx: 0, ry: 0, px: 0.5, py: 0.5 })
  })
  it("turns towards the pointer", () => {
    const right = tiltFromPoint(box, 300, 350)
    const top = tiltFromPoint(box, 200, 200)
    expect(right.ry).toBeCloseTo(12)
    expect(top.rx).toBeCloseTo(12)
    expect(tiltFromPoint(box, 100, 500).rx).toBeCloseTo(-12)
  })
  it("clamps outside the box and honours the maximum", () => {
    const far = tiltFromPoint(box, 9999, -9999, 8)
    expect(far.ry).toBeCloseTo(8)
    expect(far.rx).toBeCloseTo(8)
    expect(far.px).toBe(1)
    expect(far.py).toBe(0)
  })
  it("rests for an empty box", () => {
    expect(tiltFromPoint({ left: 0, top: 0, width: 0, height: 0 }, 5, 5)).toEqual(REST)
  })
})

describe("driftTilt", () => {
  it("stays within the maximum", () => {
    for (let t = 0; t < 20000; t += 777) {
      const d = driftTilt(t, 5)
      expect(Math.abs(d.ry)).toBeLessThanOrEqual(5)
      expect(Math.abs(d.rx)).toBeLessThanOrEqual(3)
    }
  })
})

import { thicknessRatio } from "./tilt"

describe("thicknessRatio", () => {
  it("uses measured dimensions first", () => {
    expect(thicknessRatio({ page_count: 900, dimensions: { width_mm: 100, thickness_mm: 20 } })).toBeCloseTo(0.2)
  })
  it("estimates from the page count", () => {
    expect(thicknessRatio({ page_count: 400, dimensions: null })).toBeCloseTo((400 * 0.055) / 135)
  })
  it("has a default and stays within sane bounds", () => {
    expect(thicknessRatio({ page_count: null, dimensions: null })).toBeGreaterThan(0.04)
    expect(thicknessRatio({ page_count: 5000, dimensions: null })).toBe(0.3)
    expect(thicknessRatio({ page_count: 2, dimensions: null })).toBe(0.04)
  })
})
