import { describe, expect, it } from "vitest"
import { readingPercent } from "./reading-progress"

describe("readingPercent", () => {
  it("rounds the share of pages read and caps it", () => {
    expect(readingPercent(214, 480)).toBe(45)
    expect(readingPercent(0, 480)).toBe(0)
    expect(readingPercent(600, 480)).toBe(100)
  })
  it("is null without a page or a page count", () => {
    expect(readingPercent(null, 480)).toBeNull()
    expect(readingPercent(12, null)).toBeNull()
    expect(readingPercent(12, 0)).toBeNull()
  })
})
