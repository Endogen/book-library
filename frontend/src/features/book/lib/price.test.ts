import { describe, expect, it } from "vitest"
import { formatDelta, priceDelta, priceSeries, sourceHost } from "./price"

const eur = (v: number) => `€${v.toFixed(2)}`

describe("priceDelta", () => {
  it("measures the change against the purchase price", () => {
    expect(priceDelta(21.5, 14.9)).toEqual({ amount: 6.6, percent: 44.3, direction: "up" })
    expect(priceDelta(9, 12)).toEqual({ amount: -3, percent: -25, direction: "down" })
  })
  it("is flat when nothing changed and null when a side is unknown", () => {
    expect(priceDelta(5, 5)?.direction).toBe("flat")
    expect(priceDelta(null, 5)).toBeNull()
    expect(priceDelta(5, null)).toBeNull()
  })
  it("has no percentage for a free base", () => {
    expect(priceDelta(5, 0)).toEqual({ amount: 5, percent: null, direction: "up" })
  })
})

describe("formatDelta", () => {
  it("signs amounts and percentages with a real minus", () => {
    expect(formatDelta(priceDelta(21.5, 14.9)!, eur)).toBe("+€6.60 (+44.3%)")
    expect(formatDelta(priceDelta(9, 12)!, eur)).toBe("−€3.00 (−25.0%)")
    expect(formatDelta(priceDelta(5, 5)!, eur)).toBe("no change")
    expect(formatDelta(priceDelta(5, 0)!, eur)).toBe("+€5.00")
  })
})

describe("priceSeries", () => {
  it("drops unpriced and malformed points and sorts by time", () => {
    const point = (price: number | null, checked_at: string) => ({ price, currency: "EUR", availability: null, source: null, checked_at })
    const series = priceSeries([point(12, "2024-06-01T00:00:00Z"), point(null, "2024-05-01T00:00:00Z"), point(10, "2024-04-01T00:00:00Z"), point(1, "nope")])
    expect(series.map((p) => p.price)).toEqual([10, 12])
  })
})

describe("sourceHost", () => {
  it("shows the host of http(s) links only", () => {
    expect(sourceHost("https://www.abebooks.com/x?y=1")).toBe("abebooks.com")
    expect(sourceHost("javascript:alert(1)")).toBeNull()
    expect(sourceHost(null)).toBeNull()
  })
})
