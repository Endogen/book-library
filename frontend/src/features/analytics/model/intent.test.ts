import { describe, expect, it } from "vitest"
import type { AnalyticsCatalog } from "@/lib/api/schemas/analytics"
import { parseIntent } from "./intent"

const m = (key: string, label: string) => ({ key, label })
const d = (key: string, label: string, natural_order = false) => ({ key, label, natural_order })

const catalog = {
  measures: [m("books", "Books"), m("pages", "Pages"), m("spent", "Spent"), m("books_read", "Books read"), m("avg_rating", "Average rating")],
  dimensions: [d("author", "Author"), d("category", "Category"), d("language", "Language"), d("published_decade", "Published decade", true), d("added_at", "Added"), d("bought_at", "Bought"), d("finished_at", "Finished")],
} as unknown as AnalyticsCatalog

describe("parseIntent", () => {
  it("reads 'measure by dimension'", () => {
    const s = parseIntent("pages by decade", catalog)
    expect(s?.measures).toEqual(["pages"])
    expect(s?.group).toEqual(["published_decade"])
    expect(s?.limit).toBeNull() // an ordered scale is never truncated
  })

  it("accepts the 'analytics:' prefix and a relative range", () => {
    const s = parseIntent("analytics: books per month last 12 months", catalog)
    expect(s?.group).toEqual(["added_at"])
    expect(s?.grain).toBe("month")
    expect(s?.range).toBe("last_12m")
  })

  it("dates a measure by the field it is about", () => {
    const s = parseIntent("spend by year", catalog)
    expect(s?.measures).toEqual(["spent"])
    expect(s?.group).toEqual(["bought_at"])
    expect(s?.dateField).toBe("bought_at")
    expect(s?.grain).toBe("year")
  })

  it("understands 'top N'", () => {
    const s = parseIntent("top 10 authors", catalog)
    expect(s?.group).toEqual(["author"])
    expect(s?.limit).toBe(10)
    expect(s?.sort).toEqual({ by: "books", dir: "desc" })
  })

  it("treats a bare dimension as books by it, but a bare measure as a number", () => {
    expect(parseIntent("languages", catalog)).toMatchObject({ measures: ["books"], group: ["language"] })
    expect(parseIntent("pages", catalog)).toMatchObject({ measures: ["pages"], group: [] })
  })

  it("takes two measures and two dimensions", () => {
    const s = parseIntent("books and pages by author and category", catalog)
    expect(s?.measures).toEqual(["books", "pages"])
    expect(s?.group).toEqual(["author", "category"])
  })

  it("does not claim ordinary searches", () => {
    expect(parseIntent("dune", catalog)).toBeNull()
    expect(parseIntent("frank herbert", catalog)).toBeNull()
    expect(parseIntent("", catalog)).toBeNull()
    expect(parseIntent("analytics:", catalog)).toBeNull()
  })
})
