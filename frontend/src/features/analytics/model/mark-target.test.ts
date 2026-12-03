import { describe, expect, it } from "vitest"
import type { AnalyticsQueryResult, ResultColumn } from "@/lib/api/schemas/analytics"
import { markTarget } from "./mark-target"

const column = { key: "added", label: "Added", kind: "dimension", type: "date", unit: null, format: null, grain: "day" } as ResultColumn
const result = { columns: [column], rows: [{ added: "2026-03-09" }], drill: [{ op: "and", children: [] }], totals: {}, meta: {} } as unknown as AnalyticsQueryResult

describe("markTarget", () => {
  it("labels the chip with the date in the owner's locale", () => {
    expect(markTarget(result, null, 0)?.label).toBe("Added: Mar 9, 2026")
    expect(markTarget(result, null, 0, { format: { locale: "en-GB" } })?.label).toBe("Added: 9 Mar 2026")
  })
})
