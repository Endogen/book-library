import { describe, expect, it } from "vitest"
import type { ResultColumn } from "@/lib/api/schemas/analytics"
import { axisLabel } from "./axis"

const month = { key: "added", label: "Added", kind: "dimension", type: "date", unit: null, format: null, grain: "month" } as ResultColumn
const cat = { key: "2026-03-01", raw: "2026-03-01", label: "Mar 2026", row: 0 }

describe("axisLabel", () => {
  it("shortens a period label in English by default", () => {
    expect(axisLabel(cat, { dimension: month })).toBe("Mar ’26")
  })

  it("writes the month in the given locale", () => {
    expect(axisLabel(cat, { dimension: month }, undefined, "de-DE")).toBe("Mär ’26")
  })
})
