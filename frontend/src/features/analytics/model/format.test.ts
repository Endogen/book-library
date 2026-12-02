import { describe, expect, it } from "vitest"
import { deltaView, formatDimensionLabel, formatValue, humanize } from "./format"

describe("formatValue", () => {
  it("formats by the catalog format with a dash for missing numbers", () => {
    expect(formatValue(1234, "integer")).toBe("1,234")
    expect(formatValue(null, "integer")).toBe("—")
    expect(formatValue(3.5761, "rating")).toBe("3.6")
    expect(formatValue(8.43, "percent")).toBe("8.4%")
    expect(formatValue(12.46, "days")).toBe("12.5 d")
    expect(formatValue(3406.82, "currency", { currency: "EUR" })).toMatch(/3,407/)
    expect(formatValue(91.5, "currency", { currency: "EUR" })).toMatch(/91\.50/)
  })

  it("compacts large axis numbers", () => {
    expect(formatValue(1500, "integer", { compact: true })).toBe("1.5K")
    expect(formatValue(999, "integer", { compact: true })).toBe("999")
    expect(formatValue(2_300_000, "integer", { compact: true })).toBe("2.3M")
  })
})

describe("deltaView", () => {
  it("prefers the percentage and colours by measure polarity", () => {
    expect(deltaView({ abs: 3, pct: 12.5 }, "up")).toEqual({ text: "+12.5%", direction: "up", tone: "good" })
    expect(deltaView({ abs: -3, pct: -17.65 }, "up")).toEqual({ text: "−17.7%", direction: "down", tone: "bad" })
  })

  it("treats a falling 'down is good' measure (days to finish) as good news", () => {
    expect(deltaView({ abs: -2, pct: -10 }, "down")).toMatchObject({ direction: "down", tone: "good" })
  })

  it("is neutral for neutral polarity, falls back to the absolute change and flat for zero", () => {
    expect(deltaView({ abs: 40, pct: 5 }, "neutral")?.tone).toBe("neutral")
    expect(deltaView({ abs: 4, pct: null }, "up")?.text).toBe("+4")
    expect(deltaView({ abs: 0, pct: 0 }, "up")).toEqual({ text: "0%", direction: "flat", tone: "neutral" })
    expect(deltaView({ abs: null, pct: null }, "up")).toBeNull()
    expect(deltaView(undefined, "up")).toBeNull()
  })
})

describe("labels", () => {
  it("humanizes enum keys", () => {
    expect(humanize("very_rare")).toBe("Very rare")
    expect(humanize("near_mint")).toBe("Near mint")
  })

  it("formats period labels by grain, short and long", () => {
    expect(formatDimensionLabel("2026-03-01", { grain: "month" })).toBe("Mar 2026")
    expect(formatDimensionLabel("2026-03-01", { grain: "month", short: true })).toBe("Mar ’26")
    expect(formatDimensionLabel("2026-04-01", { grain: "quarter" })).toBe("Q2 2026")
    expect(formatDimensionLabel("2026-01-01", { grain: "year" })).toBe("2026")
    expect(formatDimensionLabel("2026-03-09", { grain: "week" })).toBe("Week of 9 Mar 2026")
    expect(formatDimensionLabel("2026-03-09", { grain: "day" })).toBe("9 Mar 2026")
  })

  it("expands languages and humanizes enum-valued dimensions, leaving everything else alone", () => {
    expect(formatDimensionLabel("en", { key: "language" })).toBe("English")
    expect(formatDimensionLabel("very_rare", { key: "rarity", enumLike: true })).toBe("Very rare")
    expect(formatDimensionLabel("Fiction", { key: "category" })).toBe("Fiction")
    expect(formatDimensionLabel(null, { key: "category" })).toBe("Unknown")
    expect(formatDimensionLabel(true, { key: "signed" })).toBe("Yes")
  })
})
