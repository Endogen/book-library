import { describe, expect, it } from "vitest"
import type { GoalProgress } from "@/lib/api/schemas/analytics"
import { goalFigure, paceText, projectionText, ringFraction, toGoalsInput } from "./goals"

const progress = (over: Partial<GoalProgress>): GoalProgress => ({ target: 12, done: 5, pct: 41.7, expected_by_now: 4, projected: 10, status: "on_track", on_track: true, ...over })

describe("ringFraction", () => {
  it("scales pct and clamps beyond a beaten goal", () => {
    expect(ringFraction(progress({ pct: 50 }))).toBe(0.5)
    expect(ringFraction(progress({ pct: 140 }))).toBe(1)
  })
})

describe("goalFigure", () => {
  it("writes a budget in the owner's currency and locale", () => {
    expect(goalFigure(1234.5, true, { currency: "USD", locale: "en-US" })).toBe("$1,235")
    expect(goalFigure(90, true, { currency: "EUR", locale: "de-DE" })).toMatch(/^90,00\s€$/)
  })
  it("writes a count as a whole number", () => {
    expect(goalFigure(11.6, false, { locale: "de-DE" })).toBe("12")
    expect(goalFigure(1500, false, { locale: "de-DE" })).toBe("1.500")
  })
})

describe("projectionText", () => {
  it("says when the goal is reached", () => {
    expect(projectionText(progress({ status: "done", done: 12 }), "books")).toBe("Goal reached with 12 books.")
  })
  it("refuses to project too early", () => {
    expect(projectionText(progress({ projected: null }), "books")).toMatch(/too early/i)
  })
  it("states the gap to the target in both directions", () => {
    expect(projectionText(progress({ projected: 9.6 }), "books")).toMatch(/about 10 books, 2 short/)
    expect(projectionText(progress({ projected: 14 }), "books")).toMatch(/about 14 books, 2 over/)
    expect(projectionText(progress({ projected: 12 }), "books")).toMatch(/right on target/)
  })
})

describe("paceText", () => {
  it("compares with the straight-line expectation", () => {
    expect(paceText(progress({ done: 6, expected_by_now: 4 }))).toBe("2 ahead of a steady pace")
    expect(paceText(progress({ done: 3, expected_by_now: 4 }))).toBe("1 behind a steady pace")
    expect(paceText(progress({ done: 4, expected_by_now: 4.2 }))).toBe("Level with a steady pace")
  })
})

describe("toGoalsInput", () => {
  it("clears blanks, sets positive numbers and accepts a decimal comma for the budget", () => {
    expect(toGoalsInput({ reading: "24", buying: "", budget: "300,50" })).toEqual({ reading_target: 24, buying_target: null, buying_budget: 300.5 })
  })
  it("rejects zero, negatives, fractions of a book and junk", () => {
    expect(toGoalsInput({ reading: "0", buying: "", budget: "" })).toBeUndefined()
    expect(toGoalsInput({ reading: "2.5", buying: "", budget: "" })).toBeUndefined()
    expect(toGoalsInput({ reading: "", buying: "-1", budget: "" })).toBeUndefined()
    expect(toGoalsInput({ reading: "", buying: "", budget: "abc" })).toBeUndefined()
  })
})
