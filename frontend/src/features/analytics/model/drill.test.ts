import { describe, expect, it } from "vitest"
import { collectionHrefFor } from "../drill/drill-sheet"
import { drillScope } from "./drill"

const rule = (field: string, value: unknown) => ({ op: "and" as const, children: [{ field, op: "eq" as const, value }] })

describe("drillScope", () => {
  it("ANDs the widget filter with the mark's rules", () => {
    const s = drillScope({ filter: rule("has_cover", false) }, rule("category", "Fiction"), null)
    expect(s.filter.children).toHaveLength(2)
    expect(s.dateRange).toBeNull()
  })
  it("treats 'all' as no range", () => expect(drillScope({ date_range: "all" }, rule("a", 1), null).dateRange).toBeNull())
  it("keeps a real range and its date field", () => {
    const s = drillScope({ date_range: "last_30d", date_field: "finished_at" }, rule("a", 1), { field: "finished_at", from: "2026-01-01", to: "2026-01-30" })
    expect(s.dateRange).toBe("last_30d")
    expect(s.dateField).toBe("finished_at")
  })
})

describe("collectionHrefFor", () => {
  const fiction = rule("category", "Fiction")
  it("links a widget-filtered mark into the collection (widget filter and mark rules flatten into one AND)", () => {
    expect(collectionHrefFor(drillScope({ filter: { op: "and", children: [{ field: "read_status", op: "in", value: ["read"] }] } }, fiction, null))).toEqual({
      href: "/?category=Fiction&read_status=read",
      rangeDropped: false,
    })
  })
  it("drops a date range the collection cannot express, and says so", () => {
    const scope = drillScope({ date_range: "ytd" }, fiction, { field: "added_at", from: "2026-01-01", to: "2026-06-01" })
    expect(collectionHrefFor(scope)).toEqual({ href: "/?category=Fiction", rangeDropped: true })
  })
})
