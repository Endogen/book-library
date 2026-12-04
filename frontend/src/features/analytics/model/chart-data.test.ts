import { describe, expect, it } from "vitest"
import type { AnalyticsQueryResult } from "@/lib/api/schemas/analytics"
import { analyticsQueryResultSchema } from "@/lib/api/schemas/analytics"
import { buildHeatmap, buildScatter, buildSeriesData, categoryMark } from "./chart-data"

const col = (key: string, kind: "dimension" | "measure", extra: object = {}) => ({ key, label: key, kind, type: kind === "measure" ? "number" : "categorical", ...extra })
const eq = (field: string, value: unknown) => ({ op: "and" as const, children: [{ field, op: "eq" as const, value }] })

function result(columns: ReturnType<typeof col>[], rows: Record<string, unknown>[], extra: Record<string, unknown> = {}): AnalyticsQueryResult {
  const dim = columns.find((c) => c.kind === "dimension")?.key ?? ""
  return analyticsQueryResultSchema.parse({ columns, rows, drill: rows.map((r) => eq(dim, r[dim])), totals: {}, ...extra })
}

const categories = result(
  [col("category", "dimension"), col("books", "measure", { format: "integer" })],
  ["Fiction", "Poetry", "History", "Travel", "Art"].map((category, i) => ({ category, books: [50, 20, 10, 5, 2][i] })),
)

describe("buildSeriesData", () => {
  it("makes one series per measure for a single dimension", () => {
    const data = buildSeriesData(result([col("category", "dimension"), col("books", "measure"), col("pages", "measure")], [{ category: "A", books: 1, pages: 100 }, { category: "B", books: 2, pages: 50 }]))
    expect(data.categories.map((c) => c.label)).toEqual(["A", "B"])
    expect(data.series.map((s) => s.key)).toEqual(["books", "pages"])
    expect(data.values).toEqual([[1, 2], [100, 50]])
    expect(data.rows[1]).toEqual([0, 1])
  })

  it("keeps the top N and folds the rest into 'Other' for additive measures", () => {
    const data = buildSeriesData(categories, { topN: 3, additive: () => true })
    expect(data.categories.map((c) => c.label)).toEqual(["Fiction", "Poetry", "History", "Other"])
    expect(data.values[0]).toEqual([50, 20, 10, 7])
    expect(data.categories[3].row).toBe(-1)
    expect(data.rows[0][3]).toBe(-1)
  })

  it("drops the tail instead of summing non-additive measures", () => {
    const avg = result([col("category", "dimension"), col("avg_rating", "measure")], [{ category: "A", avg_rating: 4 }, { category: "B", avg_rating: 3 }, { category: "C", avg_rating: 2 }])
    expect(buildSeriesData(avg, { topN: 2, additive: () => false }).categories.map((c) => c.label)).toEqual(["A", "B"])
  })

  it("pivots a second dimension into series, preserving the row of each cell", () => {
    const r = result(
      [col("decade", "dimension"), col("language", "dimension"), col("books", "measure")],
      [
        { decade: "1900s", language: "en", books: 3 },
        { decade: "1900s", language: "de", books: 1 },
        { decade: "1910s", language: "en", books: 2 },
      ],
    )
    const data = buildSeriesData(r)
    expect(data.categories.map((c) => c.label)).toEqual(["1900s", "1910s"])
    expect(data.series.map((s) => s.label)).toEqual(["English", "German"])
    expect(data.values).toEqual([[3, 2], [1, null]])
    expect(data.rows).toEqual([[0, 2], [1, -2]])
  })

  it("aligns the previous period by position for time series and by label otherwise", () => {
    const time = result(
      [col("added_at", "dimension", { type: "temporal", grain: "month" }), col("books", "measure")],
      [{ added_at: "2026-01-01", books: 4 }, { added_at: "2026-02-01", books: 6 }],
      { comparison: { range: { field: "added_at", from: "2025-01-01", to: "2025-02-28" }, rows: [{ added_at: "2025-01-01", books: 1 }, { added_at: "2025-02-01", books: 2 }], totals: {}, delta: {} } },
    )
    expect(buildSeriesData(time).compare).toEqual([[1, 2]])
    const byLabel = result([col("category", "dimension"), col("books", "measure")], [{ category: "A", books: 4 }, { category: "B", books: 6 }], {
      comparison: { range: { field: "added_at", from: "2025-01-01", to: "2025-02-28" }, rows: [{ category: "B", books: 5 }], totals: {}, delta: {} },
    })
    expect(buildSeriesData(byLabel).compare).toEqual([[null, 5]])
  })

  it("keeps the previous period aligned with the categories that survive the top N (and folds it into Other)", () => {
    const rows = [{ category: "A", books: 1 }, { category: "B", books: 50 }, { category: "C", books: 2 }, { category: "D", books: 40 }]
    const cmp = { range: { field: "added_at", from: "2025-01-01", to: "2025-02-28" }, rows: [{ category: "A", books: 10 }, { category: "B", books: 20 }, { category: "C", books: 30 }, { category: "D", books: 5 }], totals: {}, delta: {} }
    const r = result([col("category", "dimension"), col("books", "measure")], rows, { comparison: cmp })
    const additive = buildSeriesData(r, { topN: 2, additive: () => true })
    expect(additive.categories.map((c) => c.label)).toEqual(["B", "D", "Other"])
    expect(additive.compare).toEqual([[20, 5, 40]])
    const dropped = buildSeriesData(r, { topN: 2, additive: () => false })
    expect(dropped.compare).toEqual([[20, 5]])
  })

  it("humanizes enum labels via the label formatter", () => {
    const r = result([col("rarity", "dimension"), col("books", "measure")], [{ rarity: "very_rare", books: 1 }])
    expect(buildSeriesData(r, { enumKeys: new Set(["rarity"]) }).categories[0].label).toBe("Very rare")
  })
})

describe("composite marks", () => {
  const pivot = (langs: number) => {
    const rows = ["1900s", "1910s"].flatMap((decade) => Array.from({ length: langs }, (_, l) => ({ decade, lang: `l${l}`, books: 10 - l })))
    const drill = rows.map((x) => ({ op: "and" as const, children: [{ field: "decade", op: "eq" as const, value: x.decade }, { field: "lang", op: "eq" as const, value: x.lang }] }))
    return result([col("decade", "dimension"), col("lang", "dimension"), col("books", "measure")], rows, { drill })
  }

  it("addresses the folded Other series per category, past the last result row", () => {
    const r = pivot(10)
    const data = buildSeriesData(r, { additive: () => true, maxSeries: 8 })
    const other = data.series.findIndex((s) => s.key === "Other")
    expect(data.values[other]).toEqual([6, 6])
    const ids = data.rows[other]
    expect(ids.every((id) => id >= r.rows.length)).toBe(true)
    expect(data.composite?.[ids[0] - r.rows.length]).toEqual({ rows: [7, 8, 9] })
    expect(data.composite?.[ids[1] - r.rows.length]).toEqual({ rows: [17, 18, 19] })
  })

  it("gives each category of pivoted data a category-only mark; single-dimension categories keep their row", () => {
    const r = pivot(2)
    const data = buildSeriesData(r)
    expect(data.composite?.[categoryMark(data, 1) - r.rows.length]).toEqual({ rows: [2], fields: ["decade"] })
    const single = buildSeriesData(categories, { topN: 2, additive: () => true })
    expect([0, 1, 2].map((c) => categoryMark(single, c))).toEqual([0, 1, -1])
  })
})

describe("buildScatter / buildHeatmap", () => {
  it("maps measures to x, y and size", () => {
    const r = result([col("author", "dimension"), col("books", "measure"), col("avg_rating", "measure"), col("pages", "measure")], [{ author: "A", books: 3, avg_rating: 4.5, pages: 900 }])
    expect(buildScatter(r)).toEqual([{ row: 0, label: "A", x: 3, y: 4.5, size: 900 }])
  })

  it("builds a heatmap grid with the value extent", () => {
    const r = result([col("day", "dimension"), col("month", "dimension"), col("books", "measure")], [
      { day: "Mon", month: "Jan", books: 1 },
      { day: "Mon", month: "Feb", books: 4 },
      { day: "Tue", month: "Jan", books: 0 },
    ])
    const grid = buildHeatmap(r)
    expect(grid.xs.map((x) => x.label)).toEqual(["Mon", "Tue"])
    expect(grid.ys.map((y) => y.label)).toEqual(["Jan", "Feb"])
    expect(grid.cells.find((c) => c.x === 0 && c.y === 1)?.value).toBe(4)
    expect([grid.min, grid.max]).toEqual([0, 4])
  })
})
