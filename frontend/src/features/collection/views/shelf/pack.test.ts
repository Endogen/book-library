import { describe, expect, it } from "vitest"
import type { BookSummary } from "@/lib/api/schemas"
import { bookSummarySchema } from "@/lib/api/schemas/book"
import type { BookGroup } from "../grouping"
import { BASE_GAP, gapBetween } from "./faces"
import { MIN_SPINE_WIDTH, neighbourShift, packShelves, pullOutShift, rowHeight, scaleForWidth, shelfItemSize } from "./pack"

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

describe("shelfItemSize", () => {
  it("derives width from thickness and height from height_mm", () => {
    const size = shelfItemSize(book("a", 30), 2)
    expect(size.width).toBe(60)
    expect(size.height).toBeGreaterThanOrEqual(380)
    expect(size.height).toBeLessThanOrEqual(420)
  })

  it("falls back to a page-count estimate, then to a typical thickness", () => {
    const pages = shelfItemSize(book("a", null, { page_count: 600 }), 2).width
    const noPages = shelfItemSize(book("b", null), 2).width
    expect(pages).toBeGreaterThan(noPages)
    expect(noPages).toBeGreaterThanOrEqual(MIN_SPINE_WIDTH)
  })

  it("never renders a hair-thin spine", () => {
    expect(shelfItemSize(book("a", 2), 1).width).toBe(MIN_SPINE_WIDTH)
  })

  it("is deterministic per book but varies between books", () => {
    expect(shelfItemSize(book("a", 20), 2)).toEqual(shelfItemSize(book("a", 20), 2))
    const heights = new Set(["a", "b", "c", "d", "e", "f"].map((id) => shelfItemSize(book(id, 20), 2).height))
    expect(heights.size).toBeGreaterThan(1)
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
