import { describe, expect, it } from "vitest"
import { drillScope, scopeFilter } from "./drill"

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

describe("scopeFilter", () => {
  it("turns the resolved range into a between rule", () => {
    const s = drillScope({ date_range: "ytd" }, rule("a", 1), { field: "added_at", from: "2026-01-01", to: "2026-06-01" })
    const flat = JSON.stringify(scopeFilter(s))
    expect(flat).toContain('"op":"between"')
    expect(flat).toContain("2026-06-01")
  })
  it("leaves the filter alone without a range", () => expect(scopeFilter(drillScope({}, rule("a", 1), null)).children).toHaveLength(1))
})
