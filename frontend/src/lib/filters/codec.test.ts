import { describe, expect, it } from "vitest"
import {
  DEFAULT_SORT,
  SORT_OPTIONS,
  type BookFilters,
  activeChips,
  applyFilters,
  countActive,
  emptyFilters,
  forVisitor,
  parseFilters,
  removeChip,
  serializeFilters,
  sortOptionsFor,
  toApiQuery,
} from "./codec"

const qs = (s: string) => new URLSearchParams(s)

describe("parseFilters", () => {
  it("returns empty filters for an empty query", () => {
    expect(parseFilters(qs(""))).toEqual(emptyFilters())
  })

  it("reads repeated multi-value params and scalars", () => {
    const f = parseFilters(qs("q=dune&tag=scifi&tag=classic&rarity=rare&rating_min=4&pages_max=900&signed=true&sort=-rating"))
    expect(f).toMatchObject({
      q: "dune",
      tag: ["scifi", "classic"],
      rarity: ["rare"],
      rating_min: 4,
      pages_max: 900,
      signed: true,
      sort: "-rating",
    })
  })

  it("drops invalid enum values, bad numbers and unknown sorts", () => {
    const f = parseFilters(qs("rarity=mythic&rarity=rare&rating_min=abc&sort=bogus&read_status=nope"))
    expect(f.rarity).toEqual(["rare"])
    expect(f.rating_min).toBeUndefined()
    expect(f.sort).toBeUndefined()
    expect(f.read_status).toEqual([])
  })

  it("ignores numbers the backend would reject (a 422 would blank the whole list)", () => {
    const f = parseFilters(qs("rating_min=7&pages_min=-3&pages_max=1.5&year_min=10000&year_max=1999&price_min=-1&price_max=12.5"))
    expect(f.rating_min).toBeUndefined()
    expect(f.pages_min).toBeUndefined()
    expect(f.pages_max).toBeUndefined()
    expect(f.year_min).toBeUndefined()
    expect(f.year_max).toBe(1999)
    expect(f.price_min).toBeUndefined()
    expect(f.price_max).toBe(12.5)
    expect(parseFilters(qs("rating_min=4.5")).rating_min).toBe(4.5)
    expect(parseFilters(qs("rating_min=0")).rating_min).toBe(0)
  })

  it("cuts a search text at the backend's 200 characters", () => {
    expect(parseFilters(qs(`q=${"a".repeat(250)}`)).q).toHaveLength(200)
  })

  it("accepts plain records as used by Next searchParams", () => {
    const f = parseFilters({ tag: ["a", "b"], q: "x", view: "shelf" })
    expect(f.tag).toEqual(["a", "b"])
    expect(f.q).toBe("x")
  })

  it("trims and dedupes values", () => {
    expect(parseFilters(qs("tag=a&tag=a&tag=%20b%20")).tag).toEqual(["a", "b"])
  })
})

describe("serializeFilters", () => {
  it("round-trips", () => {
    const original = parseFilters(qs("q=dune&tag=a&tag=b&condition=mint&has_file=true&year_min=1950&sort=title"))
    expect(parseFilters(serializeFilters(original))).toEqual(original)
  })

  it("omits empty values and the default sort so URLs stay clean", () => {
    const s = serializeFilters({ ...emptyFilters(), sort: DEFAULT_SORT, q: "" })
    expect(s.toString()).toBe("")
  })

  it("emits keys in a stable order", () => {
    const s = serializeFilters(parseFilters(qs("sort=title&tag=a&q=x")))
    expect([...s.keys()]).toEqual(["q", "tag", "sort"])
  })
})

describe("applyFilters", () => {
  it("replaces filter keys but keeps unrelated params such as view and book", () => {
    const next = applyFilters(qs("view=shelf&book=42&tag=old&q=old"), { ...emptyFilters(), tag: ["new"] })
    expect(next.get("view")).toBe("shelf")
    expect(next.get("book")).toBe("42")
    expect(next.getAll("tag")).toEqual(["new"])
    expect(next.has("q")).toBe(false)
  })
})

describe("toApiQuery", () => {
  it("maps to the /books query contract with paging", () => {
    const f = parseFilters(qs("tag=a&tag=b&signed=true&rating_min=3"))
    expect(toApiQuery(f, { limit: 60, offset: 120 })).toEqual({
      tag: ["a", "b"],
      signed: true,
      rating_min: 3,
      sort: DEFAULT_SORT,
      limit: 60,
      offset: 120,
    })
  })
})

describe("chips", () => {
  it("lists one chip per active value and counts them", () => {
    const f = parseFilters(qs("q=dune&tag=a&tag=b&signed=true&rating_min=4"))
    const chips = activeChips(f)
    expect(chips.map((c) => c.label)).toEqual(["“dune”", "Tag: a", "Tag: b", "Rating ≥ 4", "Signed"])
    expect(countActive(f)).toBe(5)
  })

  it("removes exactly one value", () => {
    const f = parseFilters(qs("tag=a&tag=b&signed=true"))
    const chips = activeChips(f)
    const without = removeChip(f, chips[0])
    expect(without.tag).toEqual(["b"])
    expect(without.signed).toBe(true)
    expect(removeChip(without, activeChips(without)[1]).signed).toBeUndefined()
  })

  it("does not count sort as an active filter", () => {
    expect(countActive(parseFilters(qs("sort=title")))).toBe(0)
  })
})

describe("what a visitor may filter and sort by", () => {
  it("drops the filters and the sort the backend refuses visitors (they would reveal what is hidden), keeping the rest", () => {
    const owner: BookFilters = { ...emptyFilters(), q: "dune", tag: ["scifi"], signed: true, has_file: true, price_min: 5, price_max: 50, rating_min: 3, sort: "-price" }
    expect(forVisitor(owner)).toEqual({ ...emptyFilters(), q: "dune", tag: ["scifi"], signed: true, rating_min: 3 })
  })

  it("keeps a sort that is public", () => {
    expect(forVisitor({ ...emptyFilters(), sort: "-rating" }).sort).toBe("-rating")
  })

  it("offers visitors every sort option but the price one", () => {
    expect(sortOptionsFor(false).map((o) => o.value)).not.toContain("-price")
    expect(sortOptionsFor(true).map((o) => o.value)).toContain("-price")
    expect(sortOptionsFor(false)).toHaveLength(SORT_OPTIONS.length - 1)
  })
})
