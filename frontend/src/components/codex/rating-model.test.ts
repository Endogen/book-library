import { describe, expect, it } from "vitest"
import { MAX_RATING, ratingText, starTones, stepRating, valueAtPoint } from "./rating-model"

/** Five 20px stars with a 2px gap, starting at x = 100. */
const RECTS = Array.from({ length: 5 }, (_, i) => ({ left: 100 + i * 22, width: 20 }))

describe("valueAtPoint", () => {
  it("maps the left half of a star to x.5 and the right half to the whole value", () => {
    expect(valueAtPoint(101, RECTS)).toBe(0.5)
    expect(valueAtPoint(109, RECTS)).toBe(0.5)
    expect(valueAtPoint(111, RECTS)).toBe(1)
    expect(valueAtPoint(100 + 4 * 22 + 4, RECTS)).toBe(4.5)
    expect(valueAtPoint(100 + 4 * 22 + 16, RECTS)).toBe(5)
  })

  it("reaches every half step, independent of what is currently set", () => {
    const reached = RECTS.flatMap((r) => [valueAtPoint(r.left + r.width * 0.25, RECTS), valueAtPoint(r.left + r.width * 0.75, RECTS)])
    expect(reached).toEqual([0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5])
  })

  it("snaps a point in a gap to the nearest star and clamps outside the row", () => {
    expect(valueAtPoint(121, RECTS)).toBe(1) // 1px right of star 1 -> its right half
    expect(valueAtPoint(123, RECTS)).toBe(1.5) // 1px left of star 2 -> its left half
    expect(valueAtPoint(0, RECTS)).toBe(0.5)
    expect(valueAtPoint(5000, RECTS)).toBe(MAX_RATING)
  })

  it("has no answer without measurable stars", () => {
    expect(valueAtPoint(10, [])).toBeNull()
    expect(valueAtPoint(10, [{ left: 0, width: 0 }])).toBeNull()
  })
})

describe("stepRating", () => {
  it("steps by half a star and clamps", () => {
    expect(stepRating("ArrowRight", 4.5)).toBe(5)
    expect(stepRating("ArrowUp", 5)).toBe(5)
    expect(stepRating("ArrowLeft", 0.5)).toBe(0)
    expect(stepRating("ArrowDown", 0)).toBe(0)
    expect(stepRating("PageUp", 3)).toBe(4)
    expect(stepRating("PageDown", 0.5)).toBe(0)
  })
  it("jumps with Home and End and ignores other keys", () => {
    expect(stepRating("Home", 3)).toBe(0)
    expect(stepRating("End", 3)).toBe(MAX_RATING)
    expect(stepRating("a", 3)).toBeNull()
  })
})

describe("ratingText", () => {
  it("reads like the slider value text", () => {
    expect(ratingText(4.5)).toBe("4.5 out of 5")
    expect(ratingText(5)).toBe("5 out of 5")
    expect(ratingText(0)).toBe("Not rated")
    expect(ratingText(null)).toBe("Not rated")
  })
})

describe("starTones", () => {
  it("at rest only the committed value is solid", () => {
    expect(starTones(0, 4.5, null)).toEqual({ solid: 1, ghost: 1, ghostKind: "none" })
    expect(starTones(4, 4.5, null)).toEqual({ solid: 0.5, ghost: 0.5, ghostKind: "none" })
  })
  it("a higher preview adds a lighter 'will fill' part above the committed value", () => {
    expect(starTones(4, 4.5, 5)).toEqual({ solid: 0.5, ghost: 1, ghostKind: "add" })
    expect(starTones(0, 4.5, 5)).toEqual({ solid: 1, ghost: 1, ghostKind: "add" })
  })
  it("a lower preview ghosts the part that clicking would remove", () => {
    expect(starTones(4, 4.5, 3)).toEqual({ solid: 0, ghost: 0.5, ghostKind: "remove" })
    expect(starTones(1, 4.5, 3)).toEqual({ solid: 1, ghost: 1, ghostKind: "remove" })
  })
})
