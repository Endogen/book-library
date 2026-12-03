import { describe, expect, it } from "vitest"
import type { AnalyticsQueryResult, ResultColumn } from "@/lib/api/schemas/analytics"
import { buildLeaderboard, buildPivot, cellText, columnMax, intensity, nextSort, pageOf, sortedIndexes } from "./table-model"

const col = (key: string, kind: "dimension" | "measure", extra: Partial<ResultColumn> = {}): ResultColumn => ({ key, label: key, kind, type: kind === "measure" ? "number" : "string", unit: null, format: kind === "measure" ? "integer" : null, grain: null, ...extra }) as ResultColumn

const result = (columns: ResultColumn[], rows: Record<string, unknown>[]): AnalyticsQueryResult =>
  ({ columns, rows, drill: rows.map(() => ({ op: "and", children: [] })), totals: {}, meta: { row_count: rows.length, truncated: false, limit: 100, elapsed_ms: 1, sql_ms: 1, cached: false, time_grain: null, date_range: null } }) as unknown as AnalyticsQueryResult

describe("sortedIndexes", () => {
  const rows = [{ a: 3 }, { a: null }, { a: 9 }, { a: 3 }]
  it("keeps engine order without a sort", () => expect(sortedIndexes(rows, null)).toEqual([0, 1, 2, 3]))
  it("sorts descending, stable, nulls last", () => expect(sortedIndexes(rows, { key: "a", dir: "desc" })).toEqual([2, 0, 3, 1]))
  it("sorts ascending with nulls last", () => expect(sortedIndexes(rows, { key: "a", dir: "asc" })).toEqual([0, 3, 2, 1]))
  it("sorts text naturally", () => expect(sortedIndexes([{ t: "b10" }, { t: "b2" }], { key: "t", dir: "asc" })).toEqual([1, 0]))
})

describe("nextSort", () => {
  it("cycles measure desc, asc, off", () => {
    const m = col("n", "measure")
    const a = nextSort(null, m)
    expect(a).toEqual({ key: "n", dir: "desc" })
    const b = nextSort(a, m)
    expect(b).toEqual({ key: "n", dir: "asc" })
    expect(nextSort(b, m)).toBeNull()
  })
  it("starts dimensions ascending", () => expect(nextSort(null, col("d", "dimension"))).toEqual({ key: "d", dir: "asc" }))
})

describe("pageOf", () => {
  it("clamps the page", () => expect(pageOf(25, 9, 10)).toEqual({ page: 2, pages: 3, from: 20, to: 25 }))
  it("handles empty", () => expect(pageOf(0, 0, 10)).toEqual({ page: 0, pages: 1, from: 0, to: 0 }))
})

describe("intensity", () => {
  it("normalises and clamps", () => {
    expect(intensity(5, 10)).toBe(0.5)
    expect(intensity(-5, 10)).toBe(0)
    expect(intensity(null, 10)).toBe(0)
    expect(intensity(5, 0)).toBe(0)
  })
  it("finds a column max", () => expect(columnMax([{ a: 2 }, { a: 7 }, { a: "x" }], "a")).toBe(7))
})

describe("buildPivot", () => {
  const r = result(
    [col("lang", "dimension"), col("fmt", "dimension"), col("books", "measure")],
    [
      { lang: "en", fmt: "hc", books: 4 },
      { lang: "en", fmt: "pb", books: 6 },
      { lang: "de", fmt: "pb", books: 3 },
    ],
  )
  it("puts the first dimension in rows and sums totals", () => {
    const p = buildPivot(r, { totals: true })!
    expect(p.grid.ys.map((y) => y.raw)).toEqual(["en", "de"])
    expect(p.grid.xs.map((x) => x.raw)).toEqual(["hc", "pb"])
    expect(p.cell[1][0]).toEqual({ value: null, row: -2 })
    expect(p.rowTotals).toEqual([10, 3])
    expect(p.colTotals).toEqual([4, 9])
    expect(p.grand).toBe(13)
  })
  it("omits totals for non-additive measures", () => expect(buildPivot(r, { totals: true, additive: () => false })!.rowTotals).toBeNull())
  it("needs two dimensions", () => expect(buildPivot(result([col("lang", "dimension"), col("books", "measure")], []))).toBeNull())
})

describe("buildLeaderboard", () => {
  it("ranks with shared ties and relative bars", () => {
    const r = result([col("author", "dimension"), col("books", "measure")], [{ author: "A", books: 5 }, { author: "B", books: 10 }, { author: "C", books: 5 }, { author: "D", books: 1 }])
    const out = buildLeaderboard(r, { limit: 3 })
    expect(out.map((o) => [o.label, o.rank])).toEqual([["B", 1], ["A", 2], ["C", 2]])
    expect(out.map((o) => o.share)).toEqual([1, 0.5, 0.5])
    expect(out[0].row).toBe(1)
  })
  it("starts at rank 1 even when the leading values are missing (an average with no data)", () => {
    const r = result([col("author", "dimension"), col("avg_rating", "measure")], [{ author: "A", avg_rating: null }, { author: "B", avg_rating: null }])
    expect(buildLeaderboard(r).map((o) => o.rank)).toEqual([1, 1])
  })
})

describe("cellText", () => {
  const spent = col("spent", "measure", { format: "currency" })
  const added = col("added", "dimension", { grain: "day" })

  it("writes a money cell in the currency and locale it is given", () => {
    expect(cellText(spent, 91.5, { format: { currency: "USD", locale: "en-US" } })).toBe("$91.50")
    expect(cellText(spent, 91.5, { format: { currency: "EUR", locale: "de-DE" } })).toMatch(/^91,50\s€$/)
    expect(cellText(spent, 3406.82, { format: { currency: "JPY", locale: "ja-JP" } })).toMatch(/^[¥￥]3,407$/)
  })

  it("keeps the compact flag next to the locale", () => {
    expect(cellText(spent, 2_300_000, { format: { currency: "USD", locale: "de-DE" } }, true)).toMatch(/^2,3\sMio\.$/)
  })

  it("writes a date cell in the given locale", () => {
    expect(cellText(added, "2026-03-09", { format: { locale: "en-GB" } })).toBe("9 Mar 2026")
    expect(cellText(added, "2026-03-09")).toBe("Mar 9, 2026")
  })

  it("labels leaderboard rows in the given locale", () => {
    const r = result([added, col("books", "measure")], [{ added: "2026-03-09", books: 3 }])
    expect(buildLeaderboard(r, { format: { locale: "en-GB" } })[0].label).toBe("9 Mar 2026")
  })
})
