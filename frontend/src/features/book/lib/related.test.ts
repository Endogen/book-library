import { describe, expect, it } from "vitest"
import type { BookSummary } from "@/lib/api/schemas"
import { byAuthor, bySharedTags, selectRelated, seriesSiblings } from "./related"

const book = (id: string, over: Partial<BookSummary> & { series_name?: string | null; series_index?: number | null } = {}) =>
  ({
    id,
    title: id.toUpperCase(),
    subtitle: null,
    authors: [],
    barcode: null,
    cover_image_id: null,
    spine_color: null,
    spine_image_id: null,
    dimensions: null,
    page_count: null,
    rating: null,
    rarity: null,
    tags: [],
    categories: [],
    read_status: null,
    has_file: false,
    published_date: null,
    binding: null,
    series_name: null,
    series_index: null,
    ...over,
  }) as BookSummary & { series_name: string | null; series_index: number | null }

const subject = { id: "s", authors: ["Frank Herbert"], tags: ["classic", "desert"], categories: ["Science fiction"], series_name: "Dune" }

describe("seriesSiblings", () => {
  it("returns the other volumes in series order, unnumbered last", () => {
    const pool = [
      book("c", { series_name: "dune", series_index: 3 }),
      book("a", { series_name: "Dune", series_index: 1 }),
      book("x", { series_name: "Dune", series_index: null }),
      book("other", { series_name: "Foundation", series_index: 1 }),
      book("s", { series_name: "Dune", series_index: 2 }),
    ]
    expect(seriesSiblings(subject, pool).map((b) => b.id)).toEqual(["a", "c", "x"])
  })
  it("is empty for a book without a series", () => {
    expect(seriesSiblings({ ...subject, series_name: null }, [book("a", { series_name: "Dune" })])).toEqual([])
  })
})

describe("byAuthor / bySharedTags", () => {
  it("matches authors case-insensitively and never the book itself", () => {
    const pool = [book("s", { authors: ["Frank Herbert"] }), book("b", { authors: ["frank herbert"] }), book("c", { authors: ["Ursula Le Guin"] })]
    expect(byAuthor(subject, pool).map((b) => b.id)).toEqual(["b"])
  })
  it("ranks by shared tags and categories and drops strangers", () => {
    const pool = [
      book("one", { tags: ["classic"] }),
      book("two", { tags: ["classic", "desert"], categories: ["Science fiction"] }),
      book("none", { tags: ["cooking"] }),
    ]
    expect(bySharedTags(subject, pool).map((b) => b.id)).toEqual(["two", "one"])
  })
})

describe("selectRelated", () => {
  it("orders groups series, author, tags and shows each book once", () => {
    const sibling = book("sib", { authors: ["Frank Herbert"], tags: ["classic"], series_name: "Dune", series_index: 2 })
    const pool = [sibling, book("auth", { authors: ["Frank Herbert"] }), book("tagged", { tags: ["desert"] }), book("stranger")]
    const groups = selectRelated(subject, pool, [sibling])
    expect(groups.map((g) => g.kind)).toEqual(["series", "author", "tags"])
    expect(groups.flatMap((g) => g.books.map((b) => b.id))).toEqual(["sib", "auth", "tagged"])
    expect(groups[0].title).toBe("More in Dune")
  })
  it("omits empty groups and caps each group", () => {
    const pool = Array.from({ length: 12 }, (_, i) => book(`t${i}`, { tags: ["classic"] }))
    const groups = selectRelated({ ...subject, series_name: null }, pool, [], 5)
    expect(groups).toHaveLength(1)
    expect(groups[0].books).toHaveLength(5)
  })
})
