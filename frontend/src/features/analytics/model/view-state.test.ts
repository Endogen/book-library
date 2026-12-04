import { describe, expect, it } from "vitest"
import type { FilterGroup, Widget } from "@/lib/api/schemas/analytics"
import { analyticsQuerySchema } from "@/lib/api/schemas/analytics"
import { crossFor, selectedMarks, toggleCross, type CrossFilter } from "./cross-filter"
import { History } from "./history"
import { applyViewState, emptyView, parseViewState, rangeFromParam, rangeToParam } from "./view-state"
import { resolveWidgetQuery, sparkQuery } from "./widget-query"

const eq = (field: string, value: unknown): FilterGroup => ({ op: "and", children: [{ field, op: "eq", value }] })
const cross = (widget: string, label: string, filter: FilterGroup): CrossFilter => ({ id: `${widget}:${label}`, widget, label, filter })

describe("view state <-> URL", () => {
  it("round-trips filter, range, compare, cross filters and the selected widget", () => {
    const state = {
      filter: eq("language", "de"),
      range: { from: "2026-01-01", to: "2026-03-31" },
      compare: "previous_year" as const,
      cross: [cross("w1", "Fiction", eq("category", "Fiction"))],
      widget: "w2",
    }
    const params = applyViewState(new URLSearchParams("keep=1"), state)
    expect(params.get("keep")).toBe("1")
    expect(params.get("range")).toBe("2026-01-01..2026-03-31")
    expect(parseViewState(new URLSearchParams(params.toString()))).toEqual(state)
  })

  it("omits defaults so the plain dashboard URL stays clean", () => {
    expect(applyViewState(new URLSearchParams(), emptyView()).toString()).toBe("")
  })

  it("is lenient with hand-edited garbage", () => {
    const parsed = parseViewState(new URLSearchParams("f=%7Bnope&range=forever&cmp=sideways&x=1&w="))
    expect(parsed).toEqual(emptyView())
  })

  it("encodes presets and windows", () => {
    expect(rangeToParam("last_90d")).toBe("last_90d")
    expect(rangeFromParam("last_90d")).toBe("last_90d")
    expect(rangeFromParam("2026-02-01..2026-02-28")).toEqual({ from: "2026-02-01", to: "2026-02-28" })
    expect(rangeFromParam("2026-02-30..x")).toBeNull()
    expect(rangeFromParam(null)).toBeNull()
  })

  it("keeps the 'none' compare switch", () => {
    expect(parseViewState(new URLSearchParams("cmp=none")).compare).toBe("none")
  })
})

describe("cross filtering", () => {
  const fiction = cross("a", "Fiction", eq("category", "Fiction"))
  const poetry = cross("a", "Poetry", eq("category", "Poetry"))
  const english = cross("b", "English", eq("language", "en"))

  it("toggles: clicking the selected mark again clears it", () => {
    expect(toggleCross([fiction], fiction)).toEqual([])
  })

  it("replaces the selection within the same widget unless additive", () => {
    expect(toggleCross([fiction], poetry)).toEqual([poetry])
    expect(toggleCross([fiction], poetry, true)).toEqual([fiction, poetry])
    expect(toggleCross([fiction], english)).toEqual([fiction, english])
  })

  it("applies other widgets' selections to a widget, never its own", () => {
    expect(crossFor([fiction, english], "a")).toEqual([english.filter])
    expect(crossFor([fiction, english], "c")).toEqual([fiction.filter, english.filter])
  })

  it("tells which marks of a widget are selected", () => {
    const selected = selectedMarks([fiction, english], "a", [eq("category", "Fiction"), eq("category", "Poetry")])
    expect([...selected]).toEqual([0])
  })
})

describe("resolveWidgetQuery", () => {
  const widget = (query: object): Widget => ({
    id: "w",
    type: "bar",
    title: "t",
    viz: {},
    layout: { x: 0, y: 0, w: 4, h: 4 },
    query: analyticsQuerySchema.parse({ measures: ["books"], dimensions: ["category"], ...query }),
  })
  const base = { filter: { op: "and" as const, children: [] }, range: null, defaultRange: null, compare: null, cross: [] as CrossFilter[] }

  it("AND-s the widget filter with the global filter and other widgets' cross filters", () => {
    const q = resolveWidgetQuery(widget({ filter: eq("language", "en") }), { ...base, filter: eq("rarity", "rare"), cross: [fiction(), cross("w", "x", eq("tag", "own"))] })
    // AND groups flatten into one AND, so the drill-down link into the collection stays expressible.
    expect(q.filter).toEqual({ op: "and", children: [eq("language", "en"), eq("rarity", "rare"), eq("category", "Fiction")].flatMap((g) => g.children) })
  })

  it("keeps a lone widget filter unwrapped and an empty one empty", () => {
    expect(resolveWidgetQuery(widget({}), base).filter).toEqual({ op: "and", children: [] })
  })

  it("lets the dashboard range win over the widget's own preset, falling back to dashboard default", () => {
    expect(resolveWidgetQuery(widget({ date_range: "last_12m" }), { ...base, range: "last_90d" }).date_range).toBe("last_90d")
    expect(resolveWidgetQuery(widget({ date_range: "last_12m" }), base).date_range).toBe("last_12m")
    expect(resolveWidgetQuery(widget({}), { ...base, defaultRange: "ytd" }).date_range).toBe("ytd")
  })

  it("applies the compare switch only where a range exists, and 'none' strips widget defaults", () => {
    expect(resolveWidgetQuery(widget({ date_range: "last_12m" }), { ...base, compare: "previous_period" }).compare).toBe("previous_period")
    expect(resolveWidgetQuery(widget({}), { ...base, compare: "previous_period" }).compare).toBeNull()
    expect(resolveWidgetQuery(widget({ date_range: "last_12m", compare: "previous_year" }), { ...base, compare: "none" }).compare).toBeNull()
    expect(resolveWidgetQuery(widget({ date_range: "last_12m", compare: "previous_year" }), base).compare).toBe("previous_year")
    expect(resolveWidgetQuery(widget({ date_range: "all", compare: "previous_year" }), base).compare).toBeNull()
  })

  function fiction() {
    return cross("a", "Fiction", eq("category", "Fiction"))
  }
})

describe("sparkQuery", () => {
  it("derives a trend query from the KPI's own query", () => {
    const q = analyticsQuerySchema.parse({ measures: ["books"], date_range: "last_30d", compare: "previous_period", date_field: "added_at", filter: eq("language", "en") })
    expect(sparkQuery(q, { dimension: "added_at", time_grain: "week" })).toMatchObject({
      measures: ["books"],
      dimensions: ["added_at"],
      time_grain: "week",
      compare: null,
      date_range: "last_30d",
      filter: eq("language", "en"),
      sort: [{ by: "added_at", dir: "asc" }],
    })
  })
})

describe("History", () => {
  it("undoes and redoes, clearing redo on a new edit", () => {
    let h = History.init("a")
    h = h.push("b").push("c")
    expect(h.present).toBe("c")
    h = h.undo()
    expect(h.present).toBe("b")
    expect(h.canRedo).toBe(true)
    h = h.redo()
    expect(h.present).toBe("c")
    h = h.undo().undo().push("z")
    expect([h.present, h.canRedo, h.canUndo]).toEqual(["z", false, true])
  })

  it("coalesces edits with the same key into one undo step and caps the stack", () => {
    let h = History.init("")
    for (const t of ["a", "ab", "abc"]) h = h.push(t, "title")
    expect(h.undo().present).toBe("")
    let big = History.init(0, 5)
    for (let i = 1; i <= 20; i++) big = big.push(i)
    let steps = 0
    while (big.canUndo) {
      big = big.undo()
      steps++
    }
    expect(steps).toBe(5)
  })
})
