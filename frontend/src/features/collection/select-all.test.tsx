import { act, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useEffect } from "react"
import { describe, expect, it, vi } from "vitest"
import { AuthUiProvider } from "@/features/auth"
import type { BookSummary } from "@/lib/api/schemas"
import { emptyFilters, type BookFilters } from "@/lib/filters/codec"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { BulkBar } from "./bulk-bar"
import { useSelectAllMatching } from "./select-all"
import { SelectionProvider, useSelection, useSelectionStore } from "./selection"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))

const TOTAL = 130
const ALL_IDS = Array.from({ length: TOTAL }, (_, i) => `book-${i}`)
const book = (id: string) => ({ id, title: id, authors: [], tags: [], cover_image_id: null, has_file: false }) as unknown as BookSummary
const LOADED = ALL_IDS.slice(0, 60).map(book)
const FILTERS: BookFilters = { ...emptyFilters(), tag: ["classic"], q: "ring" }

/** What the collection page wires together: the loaded page, the selection store, select-all and the bar. */
function Harness({ filters = FILTERS, total = TOTAL }: { filters?: BookFilters; total?: number }) {
  const store = useSelectionStore()
  const selection = useSelection()
  const selectAll = useSelectAllMatching(filters, total)
  useEffect(() => {
    store.setOrder(LOADED.map((b) => b.id))
    store.setActive(true)
  }, [store])
  return <BulkBar selection={selection} books={LOADED} filters={filters} selectAll={selectAll} />
}

function renderBar(props: { filters?: BookFilters; total?: number } = {}) {
  return renderWithProviders(
    <AuthUiProvider>
      <SelectionProvider>
        <Harness {...props} />
      </SelectionProvider>
    </AuthUiProvider>,
  )
}

function api() {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  const mock = installFetchMock()
    .on("GET", "/api/v1/auth/me", { json: { authenticated: true, setup_required: false } })
    .on("GET", "/api/v1/books/ids", async () => {
      await gate
      return { json: { ids: ALL_IDS, total: TOTAL } }
    })
    .on("POST", "/api/v1/books/bulk/delete", (req) => ({ json: { deleted: (req.body as { ids: string[] }).ids.length, missing: [] } }))
    .on("POST", "/api/v1/books/bulk/tags", { json: { changed: TOTAL, unchanged: 0, missing: [] } })
  return { mock, release }
}

describe("select all over the whole filtered result", () => {
  it("fetches every matching id with the collection's filters, shows a pending state, then counts them all", async () => {
    const user = userEvent.setup()
    const { mock, release } = api()
    renderBar()
    await user.click(screen.getByRole("button", { name: "Select all" }))
    expect(screen.getByRole("button", { name: "Selecting…" })).toBeDisabled()
    await act(async () => release())
    await waitFor(() => expect(screen.getByText(`${TOTAL} selected`)).toBeInTheDocument())
    const request = mock.callsTo("GET", "/api/v1/books/ids")[0]
    expect(request.url.searchParams.getAll("tag")).toEqual(["classic"])
    expect(request.url.searchParams.get("q")).toBe("ring")
    expect(request.url.searchParams.has("limit")).toBe(false)
  })

  it("deletes the whole result, not just the loaded books, and the confirmation shows the true count", async () => {
    const user = userEvent.setup()
    const { mock, release } = api()
    release()
    renderBar()
    await user.click(screen.getByRole("button", { name: "Select all" }))
    await waitFor(() => expect(screen.getByText(`${TOTAL} selected`)).toBeInTheDocument())
    await user.click(screen.getByRole("button", { name: /delete/i }))
    expect(await screen.findByRole("heading", { name: `Delete ${TOTAL} books?` })).toBeInTheDocument()
    await user.type(screen.getByLabelText(/to confirm/i), "DELETE")
    await user.click(screen.getByRole("button", { name: `Delete ${TOTAL}` }))
    await waitFor(() => expect(mock.callsTo("POST", "/api/v1/books/bulk/delete")).toHaveLength(1))
    expect((mock.callsTo("POST", "/api/v1/books/bulk/delete")[0].body as { ids: string[] }).ids).toEqual(ALL_IDS)
  })

  it("tags the whole result in one request", async () => {
    const user = userEvent.setup()
    const { mock, release } = api()
    release()
    renderBar()
    await user.click(screen.getByRole("button", { name: "Select all" }))
    await waitFor(() => expect(screen.getByText(`${TOTAL} selected`)).toBeInTheDocument())
    await user.click(screen.getByRole("button", { name: /^tag$/i }))
    await user.type(await screen.findByLabelText("Tags"), "gift")
    await user.click(screen.getByRole("button", { name: /add tags/i }))
    await waitFor(() => expect(mock.callsTo("POST", "/api/v1/books/bulk/tags")).toHaveLength(1))
    expect(mock.callsTo("POST", "/api/v1/books/bulk/tags")[0].body).toEqual({ ids: ALL_IDS, add: ["gift"], remove: [] })
  })

  it("selects at once, without a request, when every book is already loaded", async () => {
    const user = userEvent.setup()
    const { mock } = api()
    renderBar({ total: LOADED.length })
    await user.click(screen.getByRole("button", { name: "Select all" }))
    expect(screen.getByText(`${LOADED.length} selected`)).toBeInTheDocument()
    expect(mock.callsTo("GET", "/api/v1/books/ids")).toHaveLength(0)
  })
})
