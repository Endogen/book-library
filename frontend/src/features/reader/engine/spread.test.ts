import { describe, expect, it } from "vitest"
import { clampSpread, fitPageBox, layoutModeFor, leadPage, pagesOfSpread, spreadCount, spreadOfPage, turnPages } from "./spread"

describe("layoutModeFor", () => {
  it("uses two pages on wide landscape screens only", () => {
    expect(layoutModeFor(1280, 800)).toBe("spread")
    expect(layoutModeFor(1024, 768)).toBe("spread")
    expect(layoutModeFor(768, 1024)).toBe("single")
    expect(layoutModeFor(390, 844)).toBe("single")
    expect(layoutModeFor(844, 390)).toBe("single")
  })
})

describe("spread arithmetic", () => {
  it("counts spreads for odd and even page counts", () => {
    expect(spreadCount(5, "spread")).toBe(3)
    expect(spreadCount(4, "spread")).toBe(3)
    expect(spreadCount(1, "spread")).toBe(1)
    expect(spreadCount(0, "spread")).toBe(0)
    expect(spreadCount(5, "single")).toBe(5)
  })

  it("puts page 0 on the right of the first spread, with an endpaper on its left", () => {
    expect(pagesOfSpread(0, "spread", 5)).toEqual({ left: null, right: 0 })
    expect(pagesOfSpread(1, "spread", 5)).toEqual({ left: 1, right: 2 })
    expect(pagesOfSpread(2, "spread", 5)).toEqual({ left: 3, right: 4 })
    expect(pagesOfSpread(2, "spread", 4)).toEqual({ left: 3, right: null })
    expect(pagesOfSpread(3, "single", 5)).toEqual({ left: null, right: 3 })
  })

  it("maps a page to the spread that shows it and back", () => {
    for (const page of [0, 1, 2, 3, 4]) {
      const spread = spreadOfPage(page, "spread")
      const { left, right } = pagesOfSpread(spread, "spread", 5)
      expect([left, right]).toContain(page)
    }
    expect(spreadOfPage(7, "single")).toBe(7)
  })

  it("clamps spreads and reports the lead page", () => {
    expect(clampSpread(9, 5, "spread")).toBe(2)
    expect(clampSpread(-3, 5, "spread")).toBe(0)
    expect(leadPage(0, "spread", 5)).toBe(0)
    expect(leadPage(2, "spread", 5)).toBe(3)
    expect(leadPage(4, "single", 5)).toBe(4)
  })
})

describe("fitPageBox", () => {
  it("keeps the aspect ratio inside the stage", () => {
    const box = fitPageBox({ width: 1280, height: 720 }, "spread", 0.68)
    expect(box.width / box.height).toBeCloseTo(0.68, 1)
    expect(box.height).toBeLessThanOrEqual(696)
    expect(box.width * 2).toBeLessThanOrEqual(1280)
  })
  it("is limited by width on a phone", () => {
    const box = fitPageBox({ width: 360, height: 700 }, "single", 0.68)
    expect(box.width).toBeLessThanOrEqual(344)
    expect(box.height).toBeLessThan(700)
  })
})

describe("turnPages", () => {
  it("forward: the right page lifts, its back becomes the new left page, the next right page is revealed", () => {
    expect(turnPages(1, 1, "spread")).toEqual({ leftStatic: 1, rightStatic: 4, leafFront: 2, leafBack: 3 })
    // After landing, spread 2 shows (3, 4): the leaf back and the revealed page.
    expect(pagesOfSpread(2, "spread", 10)).toEqual({ left: 3, right: 4 })
  })
  it("backward: the left page lifts and lands on the right, revealing the previous left page", () => {
    expect(turnPages(2, -1, "spread")).toEqual({ leftStatic: 1, rightStatic: 4, leafFront: 2, leafBack: 3 })
    expect(pagesOfSpread(1, "spread", 10)).toEqual({ left: 1, right: 2 })
  })
  it("the first spread turns from the cover side: page 0 is the leaf front, the endpaper is raw -1", () => {
    expect(turnPages(0, 1, "spread")).toEqual({ leftStatic: -1, rightStatic: 2, leafFront: 0, leafBack: 1 })
  })
  it("single mode flips a sheet whose reverse is blank", () => {
    expect(turnPages(3, 1, "single")).toMatchObject({ leafFront: 3, rightStatic: 4 })
    expect(turnPages(3, -1, "single")).toMatchObject({ leafFront: 2, rightStatic: 3 })
  })
})
