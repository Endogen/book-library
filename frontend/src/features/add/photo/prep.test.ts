import { describe, expect, it } from "vitest"
import { enhanceForOcr, ocrSize } from "./prep"

const rgba = (values: number[]) => new Uint8ClampedArray(values.flatMap((v) => [v, v, v, 255]))

describe("enhanceForOcr", () => {
  it("stretches a washed-out picture to the full range", () => {
    const pixels = { data: rgba([100, 110, 120, 130, 140, 150, 160, 170, 180, 190]), width: 5, height: 2 }
    enhanceForOcr(pixels, 0)
    const grey = Array.from({ length: 10 }, (_, i) => pixels.data[i * 4])
    expect(Math.min(...grey)).toBe(0)
    expect(Math.max(...grey)).toBe(255)
    expect(grey).toEqual([...grey].sort((a, b) => a - b))
  })

  it("converts colour to luminance and opaque alpha", () => {
    const pixels = { data: new Uint8ClampedArray([255, 0, 0, 10, 0, 255, 0, 10, 0, 0, 255, 10, 255, 255, 255, 10]), width: 4, height: 1 }
    enhanceForOcr(pixels, 0)
    for (let i = 0; i < 4; i++) {
      expect(pixels.data[i * 4]).toBe(pixels.data[i * 4 + 1])
      expect(pixels.data[i * 4]).toBe(pixels.data[i * 4 + 2])
      expect(pixels.data[i * 4 + 3]).toBe(255)
    }
    expect(pixels.data[12]).toBeGreaterThan(pixels.data[8])
  })

  it("keeps a flat image flat instead of dividing by zero", () => {
    const pixels = { data: rgba([77, 77, 77, 77]), width: 2, height: 2 }
    expect(() => enhanceForOcr(pixels)).not.toThrow()
    expect(new Set(Array.from({ length: 4 }, (_, i) => pixels.data[i * 4])).size).toBe(1)
  })

  it("clips outliers so one glare pixel does not flatten the text", () => {
    const base = Array.from({ length: 98 }, (_, i) => 100 + (i % 20))
    const pixels = { data: rgba([...base, 0, 255]), width: 100, height: 1 }
    enhanceForOcr(pixels, 0.02)
    const mid = Array.from({ length: 98 }, (_, i) => pixels.data[i * 4])
    expect(Math.max(...mid) - Math.min(...mid)).toBeGreaterThan(200)
  })
})

describe("ocrSize", () => {
  it("shrinks big photos and leaves small ones", () => {
    expect(ocrSize(4000, 3000)).toEqual({ width: 1800, height: 1350 })
    expect(ocrSize(800, 1200)).toEqual({ width: 800, height: 1200 })
  })
})
