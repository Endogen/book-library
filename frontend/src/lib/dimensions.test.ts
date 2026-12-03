import { describe, expect, it } from "vitest"
import { MAX_MM, defaultLengthUnit, formatDimensions, formatLength, lengthProblem, lengthText, parseLengthMm } from "./dimensions"

describe("formatLength / formatDimensions", () => {
  it("shows one decimal in cm and two in inches", () => {
    expect(formatLength(240, "cm")).toBe("24.0")
    expect(formatLength(32, "cm")).toBe("3.2")
    expect(formatLength(241.3, "in")).toBe("9.50")
  })

  it("writes height × width × thickness with the unit once", () => {
    expect(formatDimensions({ height_mm: 240, width_mm: 160, thickness_mm: 32 }, "cm")).toBe("24.0 × 16.0 × 3.2 cm")
    expect(formatDimensions({ height_mm: 241.3, width_mm: 160, thickness_mm: 30.5 }, "in")).toBe("9.50 × 6.30 × 1.20 in")
  })

  it("marks unknown parts and gives up only when nothing is known", () => {
    expect(formatDimensions({ height_mm: 220, width_mm: null, thickness_mm: null }, "cm")).toBe("22.0 × ? × ? cm")
    expect(formatDimensions({ height_mm: null, width_mm: null, thickness_mm: null }, "cm")).toBe("—")
    expect(formatDimensions(null, "cm")).toBe("—")
  })
})

describe("lengthText (what an input shows)", () => {
  it("drops trailing zeros and keeps at most two decimals", () => {
    expect(lengthText(240, "cm")).toBe("24")
    expect(lengthText(198.1, "cm")).toBe("19.81")
    expect(lengthText(241.3, "in")).toBe("9.5")
    expect(lengthText(30.48, "in")).toBe("1.2")
  })
})

describe("parseLengthMm", () => {
  it.each([
    ["24", "cm", 240],
    ["24,5", "cm", 245],
    [" 3.2 ", "cm", 32],
    ["9.5", "in", 241.3],
    ["1/2", "cm", null],
    ["", "cm", null],
  ] as const)("%j in %s -> %j mm", (text, unit, mm) => {
    expect(parseLengthMm(text, unit)).toBe(mm)
  })

  it("rounds to a tenth of a millimetre so a unit switch never drifts", () => {
    expect(parseLengthMm("9.4488", "in")).toBe(240)
    expect(parseLengthMm("7.8", "in")).toBe(198.1)
  })

  it("round-trips every tenth of a millimetre through both units", () => {
    for (let mm = 0.1; mm <= 400; mm = Math.round((mm + 7.3) * 10) / 10) {
      expect(parseLengthMm(lengthText(mm, "cm"), "cm")).toBe(mm)
      expect(parseLengthMm(lengthText(mm, "in"), "in")).toBeCloseTo(mm, 0)
    }
  })
})

describe("lengthProblem", () => {
  it("accepts blanks and sane numbers", () => {
    expect(lengthProblem("", "cm")).toBeNull()
    expect(lengthProblem("24.5", "cm")).toBeNull()
    expect(lengthProblem("9,5", "in")).toBeNull()
  })

  it("explains what is wrong in the unit the person is typing", () => {
    expect(lengthProblem("tall", "cm")).toMatch(/number/i)
    expect(lengthProblem("0", "cm")).toBe("Between 0.1 and 100 cm")
    expect(lengthProblem("-3", "cm")).toBe("Between 0.1 and 100 cm")
    expect(lengthProblem("101", "cm")).toBe("Between 0.1 and 100 cm")
    expect(lengthProblem("40", "in")).toBe("Between 0.04 and 39.37 in")
    expect(MAX_MM).toBe(1000)
  })
})

describe("defaultLengthUnit", () => {
  it("uses inches for the US locale and centimetres everywhere else", () => {
    expect(defaultLengthUnit("en-US")).toBe("in")
    expect(defaultLengthUnit("en-GB")).toBe("cm")
    expect(defaultLengthUnit("de-AT")).toBe("cm")
    expect(defaultLengthUnit(undefined)).toBe("cm")
  })
})
