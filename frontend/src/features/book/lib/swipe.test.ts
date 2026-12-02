import { describe, expect, it } from "vitest"
import { neighborsOf, swipeIntent } from "./swipe"

describe("swipeIntent", () => {
  it("goes next on a long left swipe and previous on a long right swipe", () => {
    expect(swipeIntent({ x: -120, y: 8 }, -100)).toBe("next")
    expect(swipeIntent({ x: 120, y: -8 }, 100)).toBe("previous")
  })
  it("accepts a short flick when it is fast", () => {
    expect(swipeIntent({ x: -40, y: 0 }, -900)).toBe("next")
    expect(swipeIntent({ x: -10, y: 0 }, -900)).toBeNull()
  })
  it("ignores slow short drags and vertical scrolling", () => {
    expect(swipeIntent({ x: -40, y: 0 }, -100)).toBeNull()
    expect(swipeIntent({ x: -90, y: 140 }, -600)).toBeNull()
  })
})

describe("neighborsOf", () => {
  const ids = ["a", "b", "c"]
  it("finds neighbours and position", () => {
    expect(neighborsOf(ids, "b")).toEqual({ previous: "a", next: "c", position: 2, total: 3 })
    expect(neighborsOf(ids, "a").previous).toBeNull()
    expect(neighborsOf(ids, "c").next).toBeNull()
  })
  it("reports unknown books as outside the list", () => {
    expect(neighborsOf(ids, "z")).toEqual({ previous: null, next: null, position: null, total: 3 })
  })
})
