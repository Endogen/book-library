import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { FIXTURE_BOOKS, toApiBook } from "../../../../../fixtures/books"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { DEFAULT_CONFIG } from "./column-config"
import { ListToolbar } from "./ListToolbar"

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock("sonner", () => ({ toast }))

const books = FIXTURE_BOOKS.slice(0, 3).map(toApiBook)
// Notes is not in the list payload, so exporting it means fetching every book.
const config = { ...DEFAULT_CONFIG, columns: ["title", "notes"] }

describe("ListToolbar CSV export", () => {
  beforeEach(() => toast.error.mockClear())

  it("tells the owner when the books behind a column cannot be fetched, instead of failing silently", async () => {
    installFetchMock().on("GET", /^\/api\/v1\/books\//, { status: 500, json: { error: { code: "internal_error", message: "The database is away." } } })
    renderWithProviders(<ListToolbar books={books} config={config} dispatch={() => undefined} locale="en" cards={false} />)
    await userEvent.click(screen.getByRole("button", { name: /Export .* as CSV/ }))
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not export the CSV", { description: "The database is away." }))
    expect(screen.getByRole("button", { name: /Export .* as CSV/ })).toBeEnabled()
  })
})
