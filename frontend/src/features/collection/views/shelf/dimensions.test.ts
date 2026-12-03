import { describe, expect, it } from "vitest"
import type { BookSummary } from "@/lib/api/schemas"
import { bookSummarySchema } from "@/lib/api/schemas/book"
import { MAX_HEIGHT_MM, MAX_SPINE_PX, MIN_SPINE_PX, estimateMm, shelfSize } from "./dimensions"

const ID = "00000000-0000-4000-8000-000000000001"
const book = (extra: Partial<BookSummary> = {}, id = ID): BookSummary => bookSummarySchema.parse({ id, title: "T", authors: ["A"], ...extra })
const sized = (height_mm: number | null, width_mm: number | null, thickness_mm: number | null, extra: Partial<BookSummary> = {}) =>
  book({ dimensions: { height_mm, width_mm, thickness_mm }, ...extra })
const ids = ["a", "b", "c", "d", "e", "f", "g", "h"].map((c) => `0000000${c.charCodeAt(0)}-0000-4000-8000-000000000000`)

describe("shelfSize with measured books", () => {
  it("renders every axis from its own measurement at one px-per-mm scale", () => {
    const size = shelfSize(sized(240, 160, 32), 2)
    expect(size).toMatchObject({ height: 480, depth: 320, width: 64 })
    expect(size.estimated).toEqual({ height: false, width: false, thickness: false })
  })

  it("keeps real proportions: a tall hardcover, a small paperback and a thick tome side by side", () => {
    const hardcover = shelfSize(sized(240, 160, 35), 1.5)
    const paperback = shelfSize(sized(150, 100, 15), 1.5)
    const tome = shelfSize(sized(235, 155, 80), 1.5)
    expect(hardcover.height / paperback.height).toBeCloseTo(240 / 150, 1)
    expect(tome.width / paperback.width).toBeCloseTo(80 / 15, 0)
    expect(tome.height).toBeLessThan(hardcover.height)
    expect(hardcover.depth / paperback.depth).toBeCloseTo(1.6, 1)
  })

  it("does not jitter measured heights", () => {
    const heights = new Set(ids.map((id) => shelfSize(sized(200, 130, 20, { id }), 2).height))
    expect([...heights]).toEqual([400])
  })

  it("makes a 300 mm book fit the shelf and a 130 mm pocket book clearly small", () => {
    const folio = shelfSize(sized(300, 220, 25), 1.7)
    const pocket = shelfSize(sized(130, 80, 18), 1.7)
    expect(folio.height).toBe(510)
    expect(folio.estimated.height).toBe(false)
    expect(pocket.height / folio.height).toBeLessThan(0.45)
  })

  it("clamps absurd values so one typo cannot break a row", () => {
    expect(shelfSize(sized(900, 700, 600), 1).height).toBe(MAX_HEIGHT_MM)
    expect(shelfSize(sized(200, 130, 600), 2).width).toBe(MAX_SPINE_PX)
    expect(shelfSize(sized(200, 130, 2), 1).width).toBe(MIN_SPINE_PX)
  })
})

describe("estimates for missing measurements", () => {
  it("falls back axis by axis and says which axes are guesses", () => {
    const none = shelfSize(book({ page_count: 400 }), 1)
    expect(none.estimated).toEqual({ height: true, width: true, thickness: true })
    const heightOnly = shelfSize(sized(240, null, null, { page_count: 400 }), 1)
    expect(heightOnly.estimated).toEqual({ height: false, width: true, thickness: true })
    expect(heightOnly.height).toBe(240)
    expect(heightOnly.depth).toBe(Math.round(240 * 0.65))
  })

  it("estimates thickness as pages x 0.06 mm plus 4 mm of boards, bounded", () => {
    expect(estimateMm(book({ page_count: 400 })).thickness).toBeCloseTo(28)
    expect(estimateMm(book({ page_count: 2 })).thickness).toBe(8)
    expect(estimateMm(book({ page_count: 9000 })).thickness).toBe(90)
    expect(estimateMm(book({ page_count: null })).thickness).toBe(24)
  })

  it("estimates height from the binding, else 210 mm, and cover width as 0.65 x height", () => {
    expect(estimateMm(book({ binding: "hardcover" })).height).toBe(235)
    expect(estimateMm(book({ binding: "paperback" })).height).toBe(198)
    expect(estimateMm(book({ binding: null })).height).toBe(210)
    expect(estimateMm(book({ binding: "hardcover" })).width).toBeCloseTo(235 * 0.65)
  })

  it("varies estimated heights a little per book, always the same for the same book", () => {
    const heights = ids.map((id) => shelfSize(book({}, id), 2).height)
    expect(new Set(heights).size).toBeGreaterThan(1)
    expect(shelfSize(book({}, "x"), 2)).toEqual(shelfSize(book({}, "x"), 2))
    for (const h of heights) expect(Math.abs(h - 420)).toBeLessThanOrEqual(420 * 0.04 + 1)
  })

  it("renders an estimate exactly like a measurement of the same size", () => {
    const guess = estimateMm(book({ page_count: 300 }))
    const measured = shelfSize(sized(guess.height, guess.width, guess.thickness), 1)
    expect(measured.width).toBe(Math.round(guess.thickness))
  })
})
