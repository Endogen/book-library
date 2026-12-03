import { describe, expect, it } from "vitest"
import { analyticsCatalogSchema, type AnalyticsCatalog } from "@/lib/api/schemas/analytics"
import catalogSnapshot from "../../../../fixtures/analytics/snapshots/catalog.json"
import { toCsv } from "./csv"
import {
  chartChoiceFor,
  chooseChart,
  defaultExplorerState,
  dimensionsOf,
  effectiveChart,
  fromQuery,
  parseExplorer,
  serializeExplorer,
  toQuery,
  validTypes,
  type ExplorerState,
} from "./explorer-state"
import { parseIntent } from "./intent"
import { analyticsQueryResultSchema } from "@/lib/api/schemas/analytics"

const catalog: AnalyticsCatalog = analyticsCatalogSchema.parse(catalogSnapshot)
const state = (patch: Partial<ExplorerState>): ExplorerState => ({ ...defaultExplorerState(), ...patch })

describe("explorer state <-> query", () => {
  it("builds the engine query: group + split dimensions, pruned filter, compare only with a range", () => {
    const s = state({
      measures: ["books", "avg_rating"],
      group: ["category"],
      split: "language",
      filter: { op: "and", children: [{ field: "rating", op: "gte", value: null }, { field: "binding", op: "eq", value: "hardcover" }] },
      sort: { by: "books", dir: "desc" },
      compare: "previous_year",
    })
    expect(toQuery(s)).toEqual({
      measures: ["books", "avg_rating"],
      dimensions: ["category", "language"],
      filter: { op: "and", children: [{ field: "binding", op: "eq", value: "hardcover" }] },
      sort: [{ by: "books", dir: "desc" }],
      limit: 15,
    })
    expect(toQuery({ ...s, range: "last_12m" }).compare).toBe("previous_year")
    expect(toQuery({ ...s, range: "last_12m", dateField: "bought_at" }).date_field).toBe("bought_at")
  })

  it("round-trips through a query", () => {
    const s = state({ measures: ["spent"], group: ["bought_at"], range: "last_12m", dateField: "bought_at", grain: "quarter", compare: "previous_year", sort: { by: "bought_at", dir: "asc" }, limit: 40 })
    expect(fromQuery(toQuery(s))).toMatchObject({ measures: ["spent"], group: ["bought_at"], range: "last_12m", dateField: "bought_at", grain: "quarter", compare: "previous_year", limit: 40 })
  })
})

describe("explorer state <-> URL", () => {
  it("round-trips every field", () => {
    const s = state({
      measures: ["books", "pages"],
      group: ["published_decade"],
      split: "language",
      filter: { op: "or", children: [{ field: "tag", op: "in", value: ["a", "b"] }] },
      range: { from: "2026-01-01", to: "2026-06-30" },
      dateField: "finished_at",
      grain: "week",
      sort: { by: "pages", dir: "asc" },
      limit: 30,
      compare: "previous_period",
      chart: "heatmap",
      stacked: true,
    })
    expect(parseExplorer(new URLSearchParams(serializeExplorer(s).toString()))).toEqual(s)
  })

  it("falls back to the default explorer for an empty URL and ignores junk values", () => {
    expect(parseExplorer(new URLSearchParams())).toEqual(defaultExplorerState())
    const junk = parseExplorer(new URLSearchParams("m=books&g=category&grain=hourly&t=sankey&cmp=x&limit=-4&sort=:"))
    expect(junk).toMatchObject({ grain: null, chart: "auto", compare: null, limit: null, sort: null })
  })

  it("caps group-by at two dimensions and needs a group-by for a split", () => {
    expect(parseExplorer(new URLSearchParams("m=books&g=a,b,c")).group).toEqual(["a", "b"])
    expect(parseExplorer(new URLSearchParams("m=books&s=language")).split).toBeNull()
    expect(dimensionsOf(state({ group: ["a", "b"], split: "c" }))).toEqual(["a", "b", "c"])
  })
})

describe("chartChoiceFor", () => {
  it("opens a widget in the explorer as the same chart", () => {
    expect(chartChoiceFor("bar")).toBe("bar")
    expect(chartChoiceFor("heatmap")).toBe("heatmap")
  })

  it("lets the explorer choose for widgets that are not a chart of its own", () => {
    expect(chartChoiceFor("kpi")).toBe("auto")
    expect(chartChoiceFor("insight")).toBe("auto")
    expect(chartChoiceFor("text")).toBe("auto")
  })
})

describe("chart chooser", () => {
  it("picks by data shape", () => {
    expect(chooseChart(state({ group: [] }), catalog)).toBe("kpi")
    expect(chooseChart(state({ group: [], measures: ["books", "pages"] }), catalog)).toBe("table")
    expect(chooseChart(state({ group: ["added_at"] }), catalog)).toBe("area")
    expect(chooseChart(state({ group: ["added_at"], measures: ["avg_rating"] }), catalog)).toBe("line")
    expect(chooseChart(state({ group: ["pages"] }), catalog)).toBe("histogram")
    expect(chooseChart(state({ group: ["published_decade"] }), catalog)).toBe("column")
    expect(chooseChart(state({ group: ["read_status"] }), catalog, 4)).toBe("donut")
    expect(chooseChart(state({ group: ["author"] }), catalog, 15)).toBe("bar")
    expect(chooseChart(state({ group: ["category"], measures: ["books", "avg_rating"] }), catalog, 12)).toBe("scatter")
    expect(chooseChart(state({ group: ["finished_weekday", "finished_month"] }), catalog)).toBe("heatmap")
    expect(chooseChart(state({ group: ["published_decade", "language"] }), catalog)).toBe("column")
    expect(chooseChart(state({ group: ["added_at"], split: "category" }), catalog)).toBe("line")
  })

  it("lists only chart types the engine accepts for the shape", () => {
    const valid = validTypes(state({ group: ["added_at"] }), catalog)
    expect(valid.has("line")).toBe(true)
    expect(valid.has("scatter")).toBe(false)
    expect(valid.has("heatmap")).toBe(false)
    expect(validTypes(state({ group: ["category"] }), catalog).has("line")).toBe(false)
    expect(validTypes(state({ group: ["pages"] }), catalog).has("histogram")).toBe(true)
    expect(validTypes(state({ group: ["finished_weekday", "finished_month"] }), catalog).has("heatmap")).toBe(true)
  })

  it("honours a valid user pick and falls back to the smart choice for an invalid one", () => {
    expect(effectiveChart(state({ group: ["category"], chart: "treemap" }), catalog, 10)).toBe("treemap")
    expect(effectiveChart(state({ group: ["category"], chart: "line" }), catalog, 10)).toBe("bar")
  })
})

describe("parseIntent (command palette)", () => {
  it("understands 'pages by decade'", () => {
    expect(parseIntent("analytics: pages by decade", catalog)).toMatchObject({ measures: ["pages"], group: ["published_decade"] })
  })

  it("maps time words to the right date field, grain and range", () => {
    expect(parseIntent("books per month last 12 months", catalog)).toMatchObject({ measures: ["books"], group: ["added_at"], grain: "month", range: "last_12m" })
    expect(parseIntent("spending by month", catalog)).toMatchObject({ measures: ["spent"], group: ["bought_at"], dateField: "bought_at", grain: "month" })
    expect(parseIntent("books read per year", catalog)).toMatchObject({ measures: ["books_read"], group: ["finished_at"], grain: "year" })
  })

  it("handles top-N, several measures and bare dimensions", () => {
    expect(parseIntent("top 10 authors", catalog)).toMatchObject({ measures: ["books"], group: ["author"], limit: 10, sort: { by: "books", dir: "desc" } })
    expect(parseIntent("books and pages by category", catalog)).toMatchObject({ measures: ["books", "pages"], group: ["category"] })
    expect(parseIntent("average rating by author", catalog)).toMatchObject({ measures: ["avg_rating"], group: ["author"] })
    expect(parseIntent("languages", catalog)).toMatchObject({ measures: ["books"], group: ["language"] })
  })

  it("returns null for text that is not a query", () => {
    expect(parseIntent("dark mode", catalog)).toBeNull()
    expect(parseIntent("", catalog)).toBeNull()
    expect(parseIntent("pages by banana", catalog)).toBeNull()
  })
})

describe("toCsv", () => {
  it("quotes, escapes and neutralises formulas", () => {
    const result = analyticsQueryResultSchema.parse({
      columns: [{ key: "author", label: "Author", kind: "dimension" }, { key: "books", label: "Books", kind: "measure" }],
      rows: [{ author: 'Le Guin, Ursula "K."', books: 3 }, { author: "=SUM(A1)", books: null }],
    })
    expect(toCsv(result)).toBe('Author,Books\r\n"Le Guin, Ursula ""K."""' + ",3\r\n'=SUM(A1),")
  })
})
