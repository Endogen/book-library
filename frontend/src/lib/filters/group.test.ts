import { describe, expect, it } from "vitest"
import type { FilterGroup } from "@/lib/api/schemas/analytics"
import { emptyFilters, parseFilters } from "./codec"
import {
  andGroups,
  countConditions,
  drilldownHref,
  groupToBookFilters,
  parseGroup,
  removeNode,
  serializeGroup,
} from "./group"

const qs = (s: string) => new URLSearchParams(s)
const EMPTY: FilterGroup = { op: "and", children: [] }

describe("group URL form", () => {
  it("round-trips and omits empty groups", () => {
    const g: FilterGroup = { op: "and", children: [{ field: "tag", op: "eq", value: "classic" }] }
    expect(parseGroup(serializeGroup(g))).toEqual(g)
    expect(serializeGroup(EMPTY)).toBeNull()
  })

  it("never throws on garbage", () => {
    expect(parseGroup("{nope")).toEqual(EMPTY)
    expect(parseGroup(JSON.stringify({ op: "xor", children: [] }))).toEqual(EMPTY)
    expect(parseGroup(null)).toEqual(EMPTY)
  })

  it("accepts nested groups", () => {
    const g: FilterGroup = {
      op: "or",
      children: [{ field: "rating", op: "gte", value: 4 }, { op: "and", children: [{ field: "signed", op: "eq", value: true }] }],
    }
    expect(parseGroup(JSON.stringify(g))).toEqual(g)
    expect(countConditions(g)).toBe(2)
  })
})

describe("tree helpers", () => {
  it("removes by path and combines with AND", () => {
    const g: FilterGroup = { op: "and", children: [{ field: "tag", op: "eq", value: "a" }, { field: "tag", op: "eq", value: "b" }] }
    expect(removeNode(g, [0]).children).toEqual([{ field: "tag", op: "eq", value: "b" }])
    expect(andGroups(g, null, EMPTY)).toBe(g)
    expect(andGroups(g, g).children).toHaveLength(4) // AND groups flatten into one
  })

  it("removes nested nodes", () => {
    const g: FilterGroup = { op: "and", children: [{ op: "or", children: [{ field: "a", op: "eq", value: 1 }, { field: "b", op: "eq", value: 2 }] }] }
    expect(countConditions(removeNode(g, [0, 0]))).toBe(1)
  })
})

describe("BookFilters <-> FilterGroup", () => {
  const filters = parseFilters(qs("tag=a&tag=b&rarity=rare&rarity=legendary&signed=true&rating_min=4&year_min=1950&q=dune"))

  it("maps analytics conditions onto collection filters, search included", () => {
    const g: FilterGroup = {
      op: "and",
      children: [
        { field: "q", op: "contains", value: "dune" },
        { field: "tag", op: "eq", value: "a" },
        { field: "tag", op: "eq", value: "b" },
        { field: "rarity", op: "in", value: ["rare", "legendary"] },
        { field: "signed", op: "eq", value: true },
        { field: "rating", op: "gte", value: 4 },
        { field: "published_year", op: "gte", value: 1950 },
      ],
    }
    expect(groupToBookFilters(g)).toEqual(filters)
    expect(groupToBookFilters(EMPTY)).toEqual(emptyFilters())
  })

  it("maps only the search field to the collection's q: a title match is narrower than a search", () => {
    expect(drilldownHref({ op: "and", children: [{ field: "q", op: "contains", value: "dune" }] })).toBe("/?q=dune")
    expect(groupToBookFilters({ op: "and", children: [{ field: "title", op: "contains", value: "dune" }] })).toBeNull()
    expect(groupToBookFilters({ op: "and", children: [{ field: "q", op: "eq", value: "dune" }] })).toBeNull()
  })

  it("reads nested AND groups (a widget filter ANDed with a mark) as one flat AND", () => {
    const widget: FilterGroup = { op: "and", children: [{ field: "read_status", op: "in", value: ["read"] }] }
    const mark: FilterGroup = { op: "and", children: [{ field: "category", op: "eq", value: "Fiction" }] }
    expect(andGroups(widget, mark)).toEqual({ op: "and", children: [...widget.children, ...mark.children] })
    expect(drilldownHref(andGroups(widget, mark))).toBe("/?category=Fiction&read_status=read")
    expect(drilldownHref({ op: "and", children: [widget, { op: "and", children: [mark] }] })).toBe("/?category=Fiction&read_status=read")
    const either: FilterGroup = { op: "or", children: mark.children }
    expect(andGroups(widget, either).children).toEqual([...widget.children, either])
    expect(drilldownHref(andGroups(widget, either))).toBeNull()
  })

  it("refuses groups the collection cannot express", () => {
    expect(groupToBookFilters({ op: "or", children: [] })).toBeNull()
    expect(groupToBookFilters({ op: "and", children: [{ field: "avg_rating", op: "gt", value: 3 }] })).toBeNull()
    expect(groupToBookFilters({ op: "and", children: [{ field: "tag", op: "neq", value: "x" }] })).toBeNull()
    expect(groupToBookFilters({ op: "and", children: [{ op: "or", children: [{ field: "tag", op: "eq", value: "x" }] }] })).toBeNull()
    expect(groupToBookFilters({ op: "and", children: [{ field: "started_at", op: "gte", value: "2026-01-01" }] })).toBeNull()
  })

  it("builds collection drill-down links", () => {
    expect(drilldownHref({ op: "and", children: [{ field: "category", op: "eq", value: "Fiction" }] })).toBe("/?category=Fiction")
    expect(drilldownHref(EMPTY)).toBe("/")
    expect(drilldownHref({ op: "or", children: [] })).toBeNull()
  })

  it("refuses invalid enum values: dropping them would list every book", () => {
    const g: FilterGroup = { op: "and", children: [{ field: "rarity", op: "eq", value: "mythic" }] }
    expect(groupToBookFilters(g)).toBeNull()
    expect(groupToBookFilters({ op: "and", children: [{ field: "rarity", op: "in", value: [] }] })).toBeNull()
  })

  it("refuses ANDed conditions that one filter cannot express instead of widening or overwriting them", () => {
    const and = (...children: FilterGroup["children"]): FilterGroup => ({ op: "and", children })
    // rare AND common matches nothing; the collection's "rarity" is ANY-of, so it would list both.
    expect(groupToBookFilters(and({ field: "rarity", op: "eq", value: "rare" }, { field: "rarity", op: "eq", value: "common" }))).toBeNull()
    expect(groupToBookFilters(and({ field: "language", op: "in", value: ["en", "de"] }, { field: "language", op: "in", value: ["de", "fr"] }))).toBeNull()
    // the later, weaker bound would overwrite the stricter one
    expect(groupToBookFilters(and({ field: "rating", op: "gte", value: 4 }, { field: "rating", op: "gte", value: 3 }))).toBeNull()
    expect(groupToBookFilters(and({ field: "q", op: "contains", value: "a" }, { field: "q", op: "contains", value: "b" }))).toBeNull()
    // repeated ALL-of values are fine
    expect(groupToBookFilters(and({ field: "tag", op: "eq", value: "a" }, { field: "tag", op: "eq", value: "b" }))?.tag).toEqual(["a", "b"])
  })
})
