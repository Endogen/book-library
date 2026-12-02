import { describe, expect, it } from "vitest"
import type { BookSummary } from "@/lib/api/schemas"
import { bookSummarySchema } from "@/lib/api/schemas/book"
import { buildRails, mergeSmallGroups } from "./rails"

const book = (id: string, extra: Partial<BookSummary> = {}): BookSummary => bookSummarySchema.parse({ id, title: `T${id}`, authors: [], ...extra })

describe("buildRails smart", () => {
  const books = [
    book("1", { read_status: "reading", created_at: "2024-01-01T00:00:00Z", categories: ["Fantasy"] }),
    book("2", { read_status: "unread", created_at: "2024-03-01T00:00:00Z", rating: 5, categories: ["Fantasy"] }),
    book("3", { read_status: "read", created_at: "2024-02-01T00:00:00Z", rating: 4, categories: ["Poetry"] }),
  ]

  it("leads with reading, recent, unread and top-rated rails, skipping empty ones", () => {
    const keys = buildRails(books, "smart").map((r) => r.key)
    expect(keys.slice(0, 4)).toEqual(["reading", "recent", "unread", "top"])
    expect(buildRails([book("9", { read_status: "read" })], "smart").map((r) => r.key)).not.toContain("reading")
  })

  it("orders the recent rail newest first and the top rail by rating", () => {
    const rails = buildRails(books, "smart")
    expect(rails.find((r) => r.key === "recent")?.books.map((b) => b.id)).toEqual(["2", "3", "1"])
    expect(rails.find((r) => r.key === "top")?.books.map((b) => b.id)).toEqual(["2"])
  })

  it("caps curated rails but remembers the total", () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      book(`m${i}`, { read_status: "unread", created_at: `2024-01-${String((i % 28) + 1).padStart(2, "0")}T00:00:00Z` }),
    )
    const recent = buildRails(many, "smart").find((r) => r.key === "recent")
    expect(recent?.books).toHaveLength(24)
    expect(recent?.total).toBe(40)
  })

  it("follows with a rail per category", () => {
    expect(buildRails(books, "smart").map((r) => r.label)).toContain("Fantasy")
  })
})

describe("grouped rails", () => {
  it("folds single-book authors into one trailing rail", () => {
    const books = [book("1", { authors: ["A"] }), book("2", { authors: ["A"] }), book("3", { authors: ["B"] }), book("4", { authors: ["C"] })]
    const rails = buildRails(books, "author")
    expect(rails.map((r) => r.label)).toEqual(["A", "Other authors"])
    expect(rails[1].books.map((b) => b.id)).toEqual(["3", "4"])
  })

  it("keeps every book in exactly one rail for category mode", () => {
    const books = [book("1", { categories: ["X"] }), book("2"), book("3", { categories: ["X"] })]
    expect(buildRails(books, "category").flatMap((r) => r.books)).toHaveLength(3)
  })
})

describe("mergeSmallGroups", () => {
  it("leaves a lone small group alone", () => {
    const groups = [
      { key: "a", label: "A", books: [book("1"), book("2")] },
      { key: "b", label: "B", books: [book("3")] },
    ]
    expect(mergeSmallGroups(groups, "Other")).toEqual(groups)
  })
})
