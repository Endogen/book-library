import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type { AnalyticsQueryResult, ResultColumn } from "@/lib/api/schemas/analytics"
import { KpiTile } from "./kpi-tile"

const spent = { key: "spent", label: "Spent", kind: "measure", type: "number", unit: "money", format: "currency", grain: null } as ResultColumn
const result = {
  columns: [spent],
  rows: [{ spent: 1234.5 }],
  drill: [{ op: "and", children: [] }],
  totals: { spent: 1234.5 },
  comparison: { delta: { spent: { abs: 100.5, pct: 12.5 } } },
  meta: {},
} as unknown as AnalyticsQueryResult

const show = (format?: { currency?: string; locale?: string }) => render(<KpiTile result={result} polarity="up" compare="previous_period" label="Spent" format={format} />)

describe("KpiTile", () => {
  it("shows the figure in the owner's currency", () => {
    show({ currency: "USD", locale: "en-US" })
    expect(screen.getByRole("group", { name: "Spent: $1,235" })).toBeInTheDocument()
    expect(screen.getByText("+12.5%")).toBeInTheDocument()
  })

  it("follows the owner's locale for the figure and the change", () => {
    show({ currency: "EUR", locale: "de-DE" })
    expect(screen.getByRole("group", { name: /^Spent: 1\.235\s€$/ })).toBeInTheDocument()
    expect(screen.getByText("+12,5%")).toBeInTheDocument()
  })
})
