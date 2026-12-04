import { describe, expect, it } from "vitest"
import { analyticsQueryResultSchema, type AnalyticsQueryResult, type ResultColumn } from "@/lib/api/schemas/analytics"
import { buildSeriesData, categoryMark } from "./chart-data"
import { markFilters, markTarget } from "./mark-target"

const column = { key: "added", label: "Added", kind: "dimension", type: "date", unit: null, format: null, grain: "day" } as ResultColumn
const result = { columns: [column], rows: [{ added: "2026-03-09" }], drill: [{ op: "and", children: [] }], totals: {}, meta: {} } as unknown as AnalyticsQueryResult

const col = (key: string, kind: "dimension" | "measure") => ({ key, label: key, kind, type: kind === "measure" ? "number" : "categorical" })
const eq = (field: string, value: unknown) => ({ field, op: "eq" as const, value })

const categories = analyticsQueryResultSchema.parse({
  columns: [col("category", "dimension"), col("books", "measure")],
  rows: ["Fiction", "Poetry", "History", "Travel"].map((category, i) => ({ category, books: [50, 20, 10, 5][i] })),
  drill: ["Fiction", "Poetry", "History", "Travel"].map((c) => ({ op: "and", children: [eq("category", c)] })),
  totals: {},
})

/** decade x language, ten languages per decade (l0 biggest): with maxSeries 8, l7..l9 fold into "Other". */
function pivot(): AnalyticsQueryResult {
  const rows = ["1900s", "1910s"].flatMap((decade) => Array.from({ length: 10 }, (_, l) => ({ decade, lang: `l${l}`, books: 10 - l })))
  return analyticsQueryResultSchema.parse({
    columns: [col("decade", "dimension"), col("lang", "dimension"), col("books", "measure")],
    rows,
    drill: rows.map((x) => ({ op: "and", children: [eq("decade", x.decade), eq("lang", x.lang)] })),
    totals: {},
  })
}

describe("markTarget", () => {
  it("labels the chip with the date in the owner's locale", () => {
    expect(markTarget(result, null, 0)?.label).toBe("Added: Mar 9, 2026")
    expect(markTarget(result, null, 0, { format: { locale: "en-GB" } })?.label).toBe("Added: 9 Mar 2026")
  })

  it("uses the row's drill filter, and a nin filter for the Other category", () => {
    const data = buildSeriesData(categories, { topN: 2, additive: () => true })
    expect(markTarget(categories, data, 0)?.filter).toEqual({ op: "and", children: [eq("category", "Fiction")] })
    expect(markTarget(categories, data, data.rows[0][2])).toEqual({
      filter: { op: "and", children: [{ field: "category", op: "nin", value: ["Fiction", "Poetry"] }] },
      label: "category: Other",
    })
  })

  it("drills the folded Other series into its own category and the folded languages only", () => {
    const r = pivot()
    const data = buildSeriesData(r, { additive: () => true, maxSeries: 8 })
    const other = data.series.findIndex((s) => s.key === "Other")
    const target = markTarget(r, data, data.rows[other][0])
    const folded = (lang: string) => ({ op: "and", children: [eq("decade", "1900s"), eq("lang", lang)] })
    expect(target).toEqual({ filter: { op: "or", children: [folded("l7"), folded("l8"), folded("l9")] }, label: "decade: 1900s · lang: Other" })
  })

  it("drills a pivoted category (line and radar columns) into that category alone", () => {
    const r = pivot()
    const data = buildSeriesData(r, { additive: () => true, maxSeries: 8 })
    expect(markTarget(r, data, categoryMark(data, 1))).toEqual({ filter: { op: "and", children: [eq("decade", "1910s")] }, label: "decade: 1910s" })
  })

  it("lists the filters of composite marks after the result rows, so cross-filter selections highlight them", () => {
    const r = pivot()
    const data = buildSeriesData(r, { additive: () => true, maxSeries: 8 })
    const filters = markFilters(r, data)
    expect(filters.slice(0, r.rows.length)).toEqual(r.drill)
    expect(filters[categoryMark(data, 0)]).toEqual({ op: "and", children: [eq("decade", "1900s")] })
  })
})
