import { describe, expect, it } from "vitest"
import type { AnalyticsCatalog, FilterGroup } from "@/lib/api/schemas/analytics"
import { analyticsCatalogSchema } from "@/lib/api/schemas/analytics"
import catalogSnapshot from "../../../../fixtures/analytics/snapshots/catalog.json"
import {
  addConditionAt,
  addGroupAt,
  buildFieldIndex,
  conditionText,
  convertValue,
  defaultCondition,
  isComplete,
  opsFor,
  prune,
  removeAt,
  setFieldAt,
  setOpAt,
  setValueAt,
  toggleGroupOpAt,
  valueArity,
} from "./filter-model"

const catalog: AnalyticsCatalog = analyticsCatalogSchema.parse(catalogSnapshot)
const fields = buildFieldIndex(catalog)
const field = (key: string) => fields.get(key) as NonNullable<ReturnType<typeof fields.get>>
const group = (...children: FilterGroup["children"]): FilterGroup => ({ op: "and", children })

describe("field index", () => {
  it("merges dimensions and filter-only fields with normalised kinds and operators", () => {
    expect(field("category")).toMatchObject({ kind: "array", label: "Category" })
    expect(field("rating").kind).toBe("number")
    expect(field("title")).toMatchObject({ kind: "text", groupable: false })
    expect(field("category").groupable).toBe(true)
    expect(opsFor(field("has_cover"))).toEqual(["eq", "neq"])
    expect(opsFor(field("rarity"))).toContain("in")
  })
})

describe("defaultCondition", () => {
  it("picks a sensible operator and value shape per kind", () => {
    expect(defaultCondition(field("category"))).toEqual({ field: "category", op: "in", value: [] })
    expect(defaultCondition(field("has_cover"))).toEqual({ field: "has_cover", op: "eq", value: true })
    expect(defaultCondition(field("rating"))).toEqual({ field: "rating", op: "gte", value: null })
    expect(defaultCondition(field("title"))).toEqual({ field: "title", op: "contains", value: "" })
    expect(defaultCondition(field("added_at"))).toEqual({ field: "added_at", op: "between", value: [null, null] })
  })
})

describe("value arity and conversion", () => {
  it("knows how many inputs an operator needs", () => {
    expect(valueArity("is_null")).toBe("none")
    expect(valueArity("eq")).toBe("one")
    expect(valueArity("nin")).toBe("many")
    expect(valueArity("between")).toBe("range")
  })

  it("keeps what the user typed when the operator changes shape", () => {
    expect(convertValue("eq", "in", "Fiction")).toEqual(["Fiction"])
    expect(convertValue("in", "eq", ["A", "B"])).toBe("A")
    expect(convertValue("gte", "between", 4)).toEqual([4, null])
    expect(convertValue("between", "gte", [2, 5])).toBe(2)
    expect(convertValue("eq", "is_null", "x")).toBeNull()
    expect(convertValue("is_null", "eq", null)).toBeNull()
  })
})

describe("tree edits", () => {
  const base = group({ field: "category", op: "eq", value: "Fiction" }, { op: "or", children: [{ field: "rating", op: "gte", value: 4 }] })

  it("sets field, operator and value at a path without mutating", () => {
    const snapshot = JSON.stringify(base)
    const changed = setFieldAt(base, [0], field("rarity"))
    expect(changed.children[0]).toEqual({ field: "rarity", op: "in", value: [] })
    expect(setOpAt(base, [1, 0], "gt").children[1]).toMatchObject({ children: [{ op: "gt", value: 4 }] })
    expect(setValueAt(base, [0], "Poetry").children[0]).toMatchObject({ value: "Poetry" })
    expect(JSON.stringify(base)).toBe(snapshot)
  })

  it("adds rules and groups into any group and removes nodes", () => {
    const added = addConditionAt(base, [1], defaultCondition(field("pages")))
    expect((added.children[1] as FilterGroup).children).toHaveLength(2)
    const nested = addGroupAt(base, [])
    expect(nested.children.at(-1)).toEqual({ op: "and", children: [] })
    expect(removeAt(base, [1, 0]).children[1]).toEqual({ op: "or", children: [] })
    expect(removeAt(base, [0]).children).toHaveLength(1)
  })

  it("toggles AND/OR of a group", () => {
    expect(toggleGroupOpAt(base, []).op).toBe("or")
    expect(toggleGroupOpAt(base, [1])).toMatchObject({ children: [expect.anything(), { op: "and" }] })
  })
})

describe("prune and isComplete", () => {
  it("drops unfinished rules and empty groups, keeping valid ones", () => {
    const messy = group(
      { field: "category", op: "in", value: [] },
      { field: "rating", op: "gte", value: null },
      { field: "title", op: "contains", value: "  " },
      { field: "series", op: "is_null", value: null },
      { op: "or", children: [{ field: "language", op: "eq", value: "en" }, { field: "pages", op: "between", value: [100, null] }] },
      { op: "and", children: [] },
    )
    expect(prune(messy)).toEqual(group({ field: "series", op: "is_null", value: null }, { op: "or", children: [{ field: "language", op: "eq", value: "en" }] }))
    expect(isComplete({ field: "pages", op: "between", value: [1, 2] })).toBe(true)
    expect(isComplete({ field: "has_cover", op: "eq", value: false })).toBe(true)
  })
})

describe("conditionText", () => {
  it("reads like a sentence", () => {
    expect(conditionText({ field: "category", op: "eq", value: "Fiction" }, fields)).toBe("Category is Fiction")
    expect(conditionText({ field: "rarity", op: "in", value: ["rare", "very_rare"] }, fields)).toBe("Rarity is any of Rare, Very rare")
    expect(conditionText({ field: "rating", op: "gte", value: 4 }, fields)).toBe("Rating ≥ 4")
    expect(conditionText({ field: "pages", op: "between", value: [100, 300] }, fields)).toBe("Pages between 100 and 300")
    expect(conditionText({ field: "series", op: "is_null" }, fields)).toBe("Series is empty")
    expect(conditionText({ field: "has_cover", op: "eq", value: false }, fields)).toBe("Has cover is No")
    expect(conditionText({ field: "added_at", op: "between", value: ["2026-01-01", "2026-01-31"] }, fields)).toBe("Added between Jan 1, 2026 and Jan 31, 2026")
    expect(conditionText({ field: "added_at", op: "between", value: ["2026-01-01", "2026-01-31"] }, fields, "en-GB")).toBe("Added between 1 Jan 2026 and 31 Jan 2026")
    expect(conditionText({ field: "zzz", op: "eq", value: 1 }, fields)).toBe("zzz is 1")
  })
})
