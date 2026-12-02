import { describe, expect, it } from "vitest"
import { CAPTION, chunk, edgeThickness, gridMetrics, railMetrics, tiltFor } from "./grid-layout"

describe("gridMetrics", () => {
  it("fills the width with whole columns", () => {
    for (const width of [328, 680, 900, 1500]) {
      const m = gridMetrics(width, "m")
      const used = m.cols * m.cardWidth + (m.cols - 1) * 16
      expect(used).toBeLessThanOrEqual(width)
      expect(used).toBeGreaterThan(width - m.cols)
    }
  })

  it("shows two columns on a phone at medium density and more when smaller", () => {
    expect(gridMetrics(328, "m").cols).toBe(2)
    expect(gridMetrics(328, "s").cols).toBeGreaterThan(2)
    expect(gridMetrics(328, "l").cols).toBeLessThanOrEqual(2)
  })

  it("denser settings give more, smaller cards", () => {
    const s = gridMetrics(900, "s")
    const l = gridMetrics(900, "l")
    expect(s.cols).toBeGreaterThan(l.cols)
    expect(s.cardWidth).toBeLessThan(l.cardWidth)
  })

  it("keeps a 2:3 cover and reserves room for the caption", () => {
    const m = gridMetrics(900, "m")
    expect(m.coverHeight).toBe(Math.round(m.cardWidth * 1.5))
    expect(m.rowHeight).toBeGreaterThanOrEqual(m.coverHeight + CAPTION)
  })

  it("never returns zero columns", () => {
    expect(gridMetrics(50, "l").cols).toBe(1)
  })
})

describe("chunk", () => {
  it("splits into rows and keeps a short last row", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(chunk([], 3)).toEqual([])
  })
})

describe("railMetrics", () => {
  it("grows with density", () => {
    expect(railMetrics("l").cardWidth).toBeGreaterThan(railMetrics("s").cardWidth)
  })
})

describe("edgeThickness", () => {
  it("scales with page count within sane bounds", () => {
    expect(edgeThickness(40)).toBe(6)
    expect(edgeThickness(700)).toBeGreaterThan(edgeThickness(200))
    expect(edgeThickness(5000)).toBe(18)
    expect(edgeThickness(null)).toBeGreaterThanOrEqual(6)
  })
})

describe("tiltFor", () => {
  it("is flat in the middle and tilts toward the pointer", () => {
    const mid = tiltFor(50, 75, 100, 150)
    expect(mid.rx).toBeCloseTo(0)
    expect(mid.ry).toBeCloseTo(0)
    const corner = tiltFor(100, 0, 100, 150)
    expect(corner.ry).toBeGreaterThan(0)
    expect(corner.rx).toBeGreaterThan(0)
  })

  it("clamps pointers outside the card", () => {
    const out = tiltFor(500, -40, 100, 150, 10)
    expect(out.ry).toBe(10)
    expect(out.mx).toBe(100)
    expect(out.my).toBe(0)
  })
})
