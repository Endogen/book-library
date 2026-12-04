import { describe, expect, it } from "vitest"
import { CHIP, chipWidth, fitChips } from "./chip-fit"

const more = () => 16
const gap = CHIP.gap

describe("fitChips", () => {
  const chips = [40, 40, 40, 40]

  it("shows every chip when they all fit, with no room kept for a '+N'", () => {
    expect(fitChips(chips, 4 * 40 + 3 * gap, more)).toBe(4)
  })

  it("keeps room for the '+N' of the hidden chips", () => {
    // three chips would fit on their own (128px), but not together with "+1"
    expect(fitChips(chips, 3 * 40 + 2 * gap + 4, more)).toBe(2)
    expect(fitChips(chips, 3 * 40 + 3 * gap + 16, more)).toBe(3)
  })

  it("grows and shrinks with the column", () => {
    // one chip + "+3" needs 60px, two + "+2" 104px, three + "+1" 148px, all four 172px
    const counts = [60, 110, 150, 200].map((width) => fitChips(chips, width, more))
    expect(counts).toEqual([1, 2, 3, 4])
  })

  it("always shows one chip, even in a column narrower than it (the chip truncates)", () => {
    expect(fitChips([120, 40], 50, more)).toBe(1)
    expect(fitChips([120], 50, more)).toBe(1)
  })

  it("sizes the '+N' by the number it shows", () => {
    const wide = (hidden: number) => (hidden >= 10 ? 30 : 16)
    const many = Array.from({ length: 12 }, () => 40)
    expect(fitChips(many, 2 * 40 + 2 * gap + 16, wide)).toBe(1)
    expect(fitChips(many, 2 * 40 + 2 * gap + 30, wide)).toBe(2)
  })

  it("has nothing to show for no chips", () => {
    expect(fitChips([], 200, more)).toBe(0)
  })
})

describe("chipWidth", () => {
  it("adds padding and caps a long tag where the chip truncates", () => {
    expect(chipWidth("a")).toBeGreaterThan(CHIP.padding)
    expect(chipWidth("a very long tag name that never fits in one chip")).toBe(CHIP.max)
  })
})
