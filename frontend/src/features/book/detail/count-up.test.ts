import { describe, expect, it } from "vitest"
import { countAt, easeOutCubic } from "./count-up"

describe("easeOutCubic", () => {
  it("runs from 0 to 1 and clamps", () => {
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
    expect(easeOutCubic(2)).toBe(1)
    expect(easeOutCubic(-1)).toBe(0)
  })
  it("starts fast", () => {
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.8)
  })
})

describe("countAt", () => {
  it("interpolates to the target", () => {
    expect(countAt(100, 0, 1000)).toBe(0)
    expect(countAt(100, 1000, 1000)).toBe(100)
    expect(countAt(100, 5000, 1000)).toBe(100)
  })
  it("rounds to the requested decimals", () => {
    expect(countAt(4.5, 1000, 1000, 1)).toBe(4.5)
    expect(Number.isInteger(countAt(412, 300, 1000))).toBe(true)
  })
  it("finishes immediately without a duration", () => {
    expect(countAt(7, 0, 0)).toBe(7)
  })
})
