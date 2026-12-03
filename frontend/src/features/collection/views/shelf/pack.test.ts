import { describe, expect, it } from "vitest"
import type { BookSummary } from "@/lib/api/schemas"
import { bookSummarySchema } from "@/lib/api/schemas/book"
import type { BookGroup } from "../grouping"
import { MIN_SPINE_PX } from "./dimensions"
import { BASE_GAP, gapBetween } from "./faces"
import { neighbourShift, packShelves, pullOutShift, rowHeight, scaleForWidth } from "./pack"

const book = (id: string, thickness: number | null, extra: Partial<BookSummary> = {}): BookSummary =>
  bookSummarySchema.parse({
    id,
    title: `Book ${id}`,
    authors: ["A"],
    dimensions: thickness === null ? null : { height_mm: 200, width_mm: 130, thickness_mm: thickness },
    ...extra,
  })

const one = (books: BookSummary[], label = ""): BookGroup[] => [{ key: "all", label, books }]
const options = { width: 600, scale: 2 }

describe("packShelves sizes", () => {
  const sizes = (books: BookSummary[]) => packShelves(one(books), { width: 2000, scale: 2 })[0].items

  it("sizes each book from its own measurements at the shelf's one scale", () => {
    const [hardcover, paperback, tome] = sizes([
      book("h", 35, { dimensions: { height_mm: 240, width_mm: 160, thickness_mm: 35 } }),
      book("p", 15, { dimensions: { height_mm: 150, width_mm: 100, thickness_mm: 15 } }),
      book("t", 80, { dimensions: { height_mm: 235, width_mm: 155, thickness_mm: 80 } }),
    ])
    expect([hardcover.height, hardcover.width, hardcover.depth]).toEqual([480, 70, 320])
    expect([paperback.height, paperback.width, paperback.depth]).toEqual([300, 30, 200])
    expect(tome.width).toBe(150) // 160 px of spine, held to the shelf cap
    expect(hardcover.estimated).toEqual({ height: false, width: false, thickness: false })
  })

  it("still renders books without dimensions, flagged as estimates", () => {
    const [bare] = sizes([book("n", null, { page_count: 600 })])
    expect(bare.estimated).toEqual({ height: true, width: true, thickness: true })
    expect(bare.width).toBeGreaterThan(MIN_SPINE_PX)
    expect(bare.height).toBeGreaterThan(0)
    expect(bare.depth).toBeGreaterThan(0)
  })
})

describe("packShelves", () => {
  const many = Array.from({ length: 40 }, (_, i) => book(`b${i}`, 18 + (i % 5) * 4))

  it("places every book exactly once, in order", () => {
    const rows = packShelves(one(many), options)
    expect(rows.flatMap((r) => r.items.map((i) => i.book.id))).toEqual(many.map((b) => b.id))
  })

  it("never lets a book cross the shelf edge", () => {
    for (const row of packShelves(one(many), options)) {
      for (const item of row.items) {
        expect(item.x).toBeGreaterThanOrEqual(row.inset)
        expect(item.x + item.width).toBeLessThanOrEqual(options.width - row.inset)
      }
    }
  })

  it("does not overlap neighbours", () => {
    for (const row of packShelves(one(many), options)) {
      row.items.slice(1).forEach((item, i) => expect(item.x).toBeGreaterThanOrEqual(row.items[i].x + row.items[i].width))
    }
  })

  it("opens the gaps toward the shelf ends so the cover and back boards show between spines", () => {
    const wide = { width: 1400, scale: 1.7 }
    const [row] = packShelves(one(Array.from({ length: 24 }, (_, i) => book(`w${i}`, 16 + (i % 4) * 3))), wide)
    const gaps = row.items.slice(1).map((item, i) => item.x - (row.items[i].x + row.items[i].width))
    const first = gaps[0]
    const middle = gaps[Math.floor(gaps.length / 2)]
    expect(first).toBeGreaterThan(middle)
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(BASE_GAP)
    // every gap is exactly what faces.ts asks for at that position, owned by the book that shows its board there
    row.items.slice(1).forEach((item, i) => {
      const prev = row.items[i]
      const edge = prev.x + prev.width
      const owner = edge <= wide.width / 2 ? prev : item
      expect(gaps[i]).toBe(gapBetween(edge, wide.width / 2, owner.depth, wide.scale))
    })
  })

  it("starts each group on its own shelf and labels only its first shelf", () => {
    const groups: BookGroup[] = [
      { key: "a", label: "Austen", books: many.slice(0, 3) },
      { key: "b", label: "Borges", books: many.slice(3, 40) },
    ]
    const rows = packShelves(groups, options)
    expect(rows[0].label).toBe("Austen")
    expect(rows[1].label).toBe("Borges")
    expect(rows.filter((r) => r.label === "Borges")).toHaveLength(1)
    expect(rows[0].items).toHaveLength(3)
  })

  it("still places a single over-wide book", () => {
    const rows = packShelves(one([book("fat", 400)]), { width: 200, scale: 2 })
    expect(rows).toHaveLength(1)
    expect(rows[0].items).toHaveLength(1)
  })

  it("leans at most the last book of a group, and only when the shelf has room", () => {
    const rows = packShelves(one(many), options)
    rows.slice(0, -1).forEach((row) => row.items.forEach((item) => expect(item.lean).toBe(0)))
    const last = rows[rows.length - 1]
    last.items.slice(0, -1).forEach((item) => expect(item.lean).toBe(0))
  })

  it("packs more books per shelf on a wide container (responsive)", () => {
    const narrow = packShelves(one(many), { width: 360, scale: 1 })
    const wide = packShelves(one(many), { width: 1400, scale: 1 })
    expect(narrow.length).toBeGreaterThan(wide.length)
  })

  it("returns no shelves for no books", () => {
    expect(packShelves(one([]), options)).toEqual([])
  })
})

describe("rowHeight", () => {
  it("is headroom + tallest book + board", () => {
    const [row] = packShelves(one([book("a", 20), book("b", 20)]), options)
    const tallest = Math.max(...row.items.map((i) => i.height))
    expect(rowHeight(row)).toBeGreaterThan(tallest)
    expect(row.height).toBe(tallest)
  })
})

describe("scaleForWidth", () => {
  it("shrinks books on phones and caps them on large screens", () => {
    expect(scaleForWidth(328)).toBeLessThan(scaleForWidth(900))
    expect(scaleForWidth(3000)).toBe(scaleForWidth(1800))
  })
})

describe("neighbourShift", () => {
  it("pushes neighbours away from the active book, fading with distance", () => {
    expect(neighbourShift(3, 3)).toBe(0)
    expect(neighbourShift(4, 3)).toBeGreaterThan(neighbourShift(5, 3))
    expect(neighbourShift(2, 3)).toBeLessThan(0)
    expect(neighbourShift(2, 3)).toBe(-neighbourShift(4, 3))
    expect(neighbourShift(9, 3)).toBe(0)
  })

  it("does nothing when no book is active", () => {
    expect(neighbourShift(2, null)).toBe(0)
  })
})

describe("pullOutShift", () => {
  it("leaves books in the middle of a shelf alone", () => {
    expect(pullOutShift({ x: 100, width: 30, depth: 200 }, 800, 18)).toBe(0)
  })

  it("pulls a book at the right end back so its cover stays inside the cabinet", () => {
    const shift = pullOutShift({ x: 740, width: 30, depth: 200 }, 800, 18)
    expect(shift).toBeLessThan(0)
    expect(740 + 30 + 100 + shift).toBeLessThanOrEqual(800 - 18)
  })
})
