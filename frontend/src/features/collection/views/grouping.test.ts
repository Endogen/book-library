import { describe, expect, it } from "vitest"
import type { BookSummary } from "@/lib/api/schemas"
import { bookSummarySchema } from "@/lib/api/schemas/book"
import { groupBooks } from "./grouping"

const book = (id: string, extra: Partial<BookSummary> = {}): BookSummary =>
  bookSummarySchema.parse({ id, title: `Title ${id}`, authors: [], ...extra })

describe("groupBooks", () => {
  it("returns one unlabelled group for mode none", () => {
    const books = [book("a"), book("b")]
    expect(groupBooks(books, "none")).toEqual([{ key: "all", label: "", books }])
  })

  it("groups by first author alphabetically and keeps input order inside a group", () => {
    const books = [book("1", { authors: ["Le Guin"] }), book("2", { authors: ["Austen"] }), book("3", { authors: ["Le Guin", "Other"] })]
    const groups = groupBooks(books, "author")
    expect(groups.map((g) => g.label)).toEqual(["Austen", "Le Guin"])
    expect(groups[1].books.map((b) => b.id)).toEqual(["1", "3"])
  })

  it("puts books without the field into a trailing group, never dropping any", () => {
    const books = [book("1"), book("2", { categories: ["Fantasy"] }), book("3")]
    const groups = groupBooks(books, "category")
    expect(groups.map((g) => g.label)).toEqual(["Fantasy", "Uncategorised"])
    expect(groups.flatMap((g) => g.books)).toHaveLength(3)
  })

  it("orders series volumes by index and files standalone books last", () => {
    const books = [
      book("1", { series_name: "Earthsea", series_index: 2 }),
      book("2", { series_name: "Earthsea", series_index: 1 }),
      book("3"),
    ]
    const groups = groupBooks(books, "series")
    expect(groups.map((g) => g.label)).toEqual(["Earthsea", "Standalone"])
    expect(groups[0].books.map((b) => b.id)).toEqual(["2", "1"])
  })

  it("orders reading statuses from reading to abandoned with readable labels", () => {
    const books = [book("1", { read_status: "read" }), book("2", { read_status: "reading" }), book("3", { read_status: "unread" })]
    expect(groupBooks(books, "status").map((g) => g.label)).toEqual(["Reading", "Unread", "Read"])
  })
})
