import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { emptyFilters, type BookFilters } from "@/lib/filters/codec"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders, testQueryClient } from "@/test/render"
import { FilterPanel } from "./filter-panel"

beforeEach(() => {
  installFetchMock().on("GET", "/api/v1/facets", { json: { tags: [], categories: [], authors: [], languages: [], publishers: [] } })
})

describe("the number range boxes", () => {
  it("keep every keystroke while the URL has not caught up, and write the URL once, debounced", async () => {
    // The URL (props) never changes here: that is the moment between router.replace and the server re-render.
    const onChange = vi.fn<(next: BookFilters) => void>()
    renderWithProviders(<FilterPanel filters={emptyFilters()} onChange={onChange} />)
    const from = screen.getByRole("spinbutton", { name: "Pages from" })
    await userEvent.type(from, "123")
    expect(from).toHaveValue(123)
    expect(onChange).not.toHaveBeenCalled()
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
    expect(onChange.mock.calls[0][0].pages_min).toBe(123)
  })

  it("writes at once on blur and does not write again when the timer fires", async () => {
    const onChange = vi.fn<(next: BookFilters) => void>()
    renderWithProviders(<FilterPanel filters={emptyFilters()} onChange={onChange} />)
    await userEvent.type(screen.getByRole("spinbutton", { name: "Year published to" }), "1999")
    await userEvent.tab()
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange.mock.calls[0][0].year_max).toBe(1999)
    await new Promise((r) => setTimeout(r, 600))
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it("follows the URL when it changes elsewhere (Clear all) and the box is not focused", () => {
    const client = testQueryClient()
    const { rerender } = renderWithProviders(<FilterPanel filters={{ ...emptyFilters(), pages_min: 50 }} onChange={vi.fn()} />, { client })
    const from = screen.getByRole("spinbutton", { name: "Pages from" })
    expect(from).toHaveValue(50)
    rerender(<FilterPanel filters={emptyFilters()} onChange={vi.fn()} />)
    expect(from).toHaveValue(null)
  })
})
