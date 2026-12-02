import { describe, expect, it } from "vitest"
import type { HealthCheck } from "@/lib/api/schemas/analytics"
import { fixScope, gaugeFraction, isAllClear, scoreBand, splitChecks } from "./health"

const check = (over: Partial<HealthCheck>): HealthCheck => ({ key: "k", label: "L", description: "", count: 1, severity: "info", examples: [], filter: null, ...over })

describe("scoreBand", () => {
  it("names the score so colour is never the only signal", () => {
    expect([100, 90, 89, 75, 74, 50, 49, 0].map(scoreBand)).toEqual(["excellent", "excellent", "good", "good", "fair", "fair", "poor", "poor"])
  })
})

describe("splitChecks", () => {
  it("lists failing checks by severity then size and keeps passing ones apart", () => {
    const { failing, passing, issues } = splitChecks([
      check({ key: "a", severity: "info", count: 9 }),
      check({ key: "b", severity: "critical", count: 1 }),
      check({ key: "c", severity: "warning", count: 4 }),
      check({ key: "d", severity: "warning", count: 7 }),
      check({ key: "e", severity: "critical", count: 0 }),
    ])
    expect(failing.map((c) => c.key)).toEqual(["b", "d", "c", "a"])
    expect(passing.map((c) => c.key)).toEqual(["e"])
    expect(issues).toBe(21)
  })
})

describe("fixScope", () => {
  const filter = { op: "and" as const, children: [{ field: "has_cover", op: "eq" as const, value: false }] }
  it("scopes the book list to the check's filter", () => {
    expect(fixScope(check({ filter, count: 3 }))).toEqual({ filter, dateRange: null, resolved: null })
  })
  it("has no list without a filter or without books", () => {
    expect(fixScope(check({ count: 3 }))).toBeNull()
    expect(fixScope(check({ filter, count: 0 }))).toBeNull()
  })
})

describe("isAllClear / gaugeFraction", () => {
  it("is clear only when every check passes", () => {
    expect(isAllClear({ total_books: 1, score: 100, checks: [check({ count: 0 })] })).toBe(true)
    expect(isAllClear({ total_books: 1, score: 90, checks: [check({ count: 0 }), check({ count: 2 })] })).toBe(false)
  })
  it("clamps", () => {
    expect([gaugeFraction(-5), gaugeFraction(50), gaugeFraction(130)]).toEqual([0, 0.5, 1])
  })
})
