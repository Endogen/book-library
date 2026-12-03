import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { emptyFilters, type BookFilters } from "@/lib/filters/codec"
import { renderWithProviders } from "@/test/render"
import { installFetchMock } from "@/test/fetch-mock"
import { CollectionToolbar } from "./collection-toolbar"
import type { SelectionApi } from "./selection"

const selection: SelectionApi = { active: false, selected: new Set(), count: 0, isSelected: () => false, toggle: vi.fn(), selectAll: vi.fn(), clear: vi.fn(), setActive: vi.fn() }

async function openDrawer(filters: BookFilters) {
  installFetchMock().on("GET", "/api/v1/facets", { json: { tags: [], categories: [], authors: [], languages: [], publishers: [] } })
  renderWithProviders(<CollectionToolbar filters={filters} onChange={vi.fn()} total={3} loaded={3} isFetching={false} selection={selection} sidebar={{ open: true, toggle: vi.fn() }} />)
  await userEvent.click(screen.getByRole("button", { name: /^Filters/ }))
  return within(await screen.findByRole("dialog"))
}

describe("the filter drawer", () => {
  it("has nothing to clear when only a search is active, because Clear all keeps the search", async () => {
    const drawer = await openDrawer({ ...emptyFilters(), q: "dune" })
    expect(drawer.getByRole("button", { name: "Clear all" })).toBeDisabled()
  })

  it("can clear a facet while keeping the search", async () => {
    const drawer = await openDrawer({ ...emptyFilters(), q: "dune", tag: ["classic"] })
    expect(drawer.getByRole("button", { name: "Clear all" })).toBeEnabled()
  })
})
