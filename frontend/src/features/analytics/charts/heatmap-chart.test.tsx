import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type { SeriesData } from "../model/chart-data"
import { CalendarHeatmap } from "./heatmap-chart"

const data = {
  categories: [{ key: "2026-03-09", raw: "2026-03-09", label: "Mar 9, 2026", row: 0 }],
  series: [{ key: "books", label: "Books", measure: "books", format: "integer" }],
  values: [[3]],
  rows: [[0]],
  dimension: null,
  temporal: true,
} as unknown as SeriesData

const draw = (locale?: string) => render(<CalendarHeatmap data={data} fmt={(v) => String(v)} measureLabel="books" label="Reading calendar" locale={locale} />)

describe("CalendarHeatmap", () => {
  it("names a day in the owner's locale", () => {
    draw("de-DE")
    expect(screen.getByLabelText("9. März 2026: 3 books")).toBeInTheDocument()
  })

  it("names the weekdays in the owner's locale", () => {
    const { container } = draw("de-DE")
    expect(container.textContent).toContain("Mo")
    expect(container.textContent).not.toContain("Mon")
  })

  it("reads English by default", () => {
    draw()
    expect(screen.getByLabelText("Mar 9, 2026: 3 books")).toBeInTheDocument()
  })
})
