import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type { AnalyticsQueryResult, ResultColumn } from "@/lib/api/schemas/analytics"
import { buildSeriesData } from "../model/chart-data"
import { ChartBody } from "./chart-body"

const author = { key: "author", label: "Author", kind: "dimension", type: "string", unit: null, format: null, grain: null } as ResultColumn
const spent = { key: "spent", label: "Spent", kind: "measure", type: "number", unit: "money", format: "currency", grain: null } as ResultColumn
const result = {
  columns: [author, spent],
  rows: [{ author: "Ada", spent: 91.5 }],
  drill: [{ op: "and", children: [] }],
  totals: { spent: 91.5 },
  meta: {},
} as unknown as AnalyticsQueryResult

function draw(type: "leaderboard" | "table", format?: { currency?: string; locale?: string }) {
  const build = { format }
  render(<ChartBody type={type} result={result} data={buildSeriesData(result, build)} viz={{}} build={build} label="Spend" />)
}

describe("ChartBody", () => {
  it("shows a leaderboard value in the owner's currency", () => {
    draw("leaderboard", { currency: "USD", locale: "en-US" })
    expect(screen.getByText("$91.50")).toBeInTheDocument()
  })

  it("shows a table cell in the owner's currency and locale", () => {
    draw("table", { currency: "EUR", locale: "de-DE" })
    expect(screen.getByRole("cell", { name: /^91,50\s€$/ })).toBeInTheDocument()
  })

  it("falls back to euros in English while the settings load", () => {
    draw("table")
    expect(screen.getByRole("cell", { name: "€91.50" })).toBeInTheDocument()
  })
})
