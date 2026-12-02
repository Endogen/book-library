import { describe, expect, it } from "vitest"
import {
  DEFAULT_SORT,
  activeChips,
  applyFilters,
  countActive,
  emptyFilters,
  parseFilters,
  removeChip,
  serializeFilters,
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

describe("date filters", () => {
  it("round-trips started_from/started_to and forwards them to the API", () => {
    const f = parseFilters(qs("started_from=2026-01-01&started_to=2026-06-30"))
    expect(f.started_from).toBe("2026-01-01")
    expect(serializeFilters(f).get("started_to")).toBe("2026-06-30")
    expect(toApiQuery(f, { limit: 10, offset: 0 })).toMatchObject({ started_from: "2026-01-01", started_to: "2026-06-30" })
    expect(activeChips(f)).toHaveLength(2)
  })

  it("ignores malformed dates", () => {
    expect(parseFilters(qs("started_from=yesterday")).started_from).toBeUndefined()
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
