import { describe, expect, it } from "vitest"
import { chapterOffsets, columnCount, columnOfFraction, columnShift, fractionOfColumn, locatePage, measureOrder, pageOfChapterFraction, totalPages } from "./epub-pages"

describe("columnCount", () => {
  it("counts columns from the scroll width", () => {
    expect(columnCount(300, 300, 40)).toBe(1)
    expect(columnCount(300 * 3 + 40 * 2, 300, 40)).toBe(3)
  })
  it("never returns less than one and survives bad input", () => {
    expect(columnCount(0, 300, 40)).toBe(1)
    expect(columnCount(100, 0, 40)).toBe(1)
  })
})

describe("offsets and totals", () => {
  const counts = [3, undefined, 2, 4]
  it("treats unmeasured chapters as empty", () => {
    expect(chapterOffsets(counts)).toEqual([0, 3, 3, 5])
    expect(totalPages(counts)).toBe(9)
  })
})

describe("fractions", () => {
  it("round-trips every column", () => {
    for (const n of [1, 2, 7, 33]) for (let k = 0; k < n; k++) expect(columnOfFraction(fractionOfColumn(k, n), n)).toBe(k)
  })
  it("clamps outside 0..1", () => {
    expect(columnOfFraction(1, 4)).toBe(3)
    expect(columnOfFraction(-1, 4)).toBe(0)
  })
})

describe("page lookups", () => {
  const counts = [3, 2, 4]
  it("finds the global page of a place", () => {
    expect(pageOfChapterFraction(counts, 1, 0)).toBe(3)
    expect(pageOfChapterFraction(counts, 2, 0.99)).toBe(8)
  })
  it("is -1 for chapters that are not measured", () => {
    expect(pageOfChapterFraction([3, undefined], 1, 0)).toBe(-1)
  })
  it("locates a page in its chapter", () => {
    expect(locatePage(counts, 0)).toEqual({ chapter: 0, column: 0, count: 3 })
    expect(locatePage(counts, 4)).toEqual({ chapter: 1, column: 1, count: 2 })
    expect(locatePage(counts, 8)).toEqual({ chapter: 2, column: 3, count: 4 })
    expect(locatePage(counts, 9)).toBeNull()
  })
  it("shifts left by whole columns", () => {
    expect(columnShift(2, 300, 40)).toBe(-680)
    expect(columnShift(0, 300, 40)).toBe(-0)
  })
})

describe("measureOrder", () => {
  it("starts with the focus chapter and then goes front to back", () => {
    expect(measureOrder(5, 3)).toEqual([3, 0, 1, 2, 4])
    expect(measureOrder(3, 99)).toEqual([2, 0, 1])
    expect(measureOrder(0, 0)).toEqual([])
  })
})
