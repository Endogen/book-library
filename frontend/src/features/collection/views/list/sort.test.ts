import { describe, expect, it } from "vitest"
import { directionFor, nextSort } from "./sort"

describe("directionFor", () => {
  it("reads the direction off the sort parameter", () => {
    expect(directionFor("title", "title")).toBe("asc")
    expect(directionFor("-title", "title")).toBe("desc")
    expect(directionFor("-added", "title")).toBeNull()
  })
})

describe("nextSort", () => {
  it("starts text columns ascending and number columns descending", () => {
    expect(nextSort("-added", "title", false)).toBe("title")
    expect(nextSort("-added", "rating", true)).toBe("-rating")
  })

  it("flips the column that is already sorted", () => {
    expect(nextSort("title", "title", false)).toBe("-title")
    expect(nextSort("-title", "title", false)).toBe("title")
    expect(nextSort("-rating", "rating", true)).toBe("rating")
  })
})
