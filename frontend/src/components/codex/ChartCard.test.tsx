import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { ChartCard } from "./ChartCard"

describe("ChartCard", () => {
  it("renders the plot, legend and a collapsed table twin when ready", () => {
    render(
      <ChartCard title="By category" legend={[{ label: "Fiction", color: "var(--chart-1)", value: 3 }]} table={<table><tbody><tr><td>Fiction</td></tr></tbody></table>}>
        <svg data-testid="plot" />
      </ChartCard>,
    )
    expect(screen.getByRole("figure", { name: "By category" })).toBeInTheDocument()
    expect(screen.getByTestId("plot")).toBeInTheDocument()
    expect(screen.getByRole("list", { name: "Legend" })).toHaveTextContent("Fiction")
    expect(screen.getByText("View as table")).toBeInTheDocument()
  })

  it("shows a skeleton and hides the plot while loading", () => {
    render(<ChartCard title="Loading chart" status="loading"><svg data-testid="plot" /></ChartCard>)
    expect(screen.queryByTestId("plot")).not.toBeInTheDocument()
    expect(screen.getByRole("figure")).toHaveAttribute("aria-busy", "true")
  })

  it("announces errors and offers a retry", async () => {
    const retry = vi.fn()
    render(<ChartCard title="Broken" status="error" errorMessage="Query failed" onRetry={retry} />)
    expect(screen.getByRole("alert")).toHaveTextContent("Query failed")
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it("explains empty results", () => {
    render(<ChartCard title="Empty" status="empty" emptyMessage="No books match." />)
    expect(screen.getByRole("status")).toHaveTextContent("No books match.")
  })
})
