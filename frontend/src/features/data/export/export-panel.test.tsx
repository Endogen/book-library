import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { EXPORT_HANDOFF_KEY } from "@/features/bulk/export-selection"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { ExportPanel } from "./export-panel"

let search = ""
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/settings",
  useSearchParams: () => new URLSearchParams(search),
}))

const book = (id: string, title: string, extra: object = {}) => ({ id, title, authors: ["Someone"], cover_image_id: null, has_file: false, tags: [], categories: [], ...extra })

function mockApi(exportReply?: Parameters<ReturnType<typeof installFetchMock>["on"]>[2]) {
  return installFetchMock()
    .on("GET", "/api/v1/books", (req) => {
      const withFile = req.url.searchParams.get("has_file") === "true"
      const items = [book("a", "Dune"), book("b", "Emma", { has_file: true })]
      return { json: { items: withFile ? items.slice(1) : items, total: withFile ? 1 : 64, limit: 50, offset: 0 } }
    })
    .on(
      "POST",
      "/api/v1/export",
      exportReply ?? (() => ({ body: new Uint8Array([80, 75, 3, 4]), headers: { "content-type": "application/zip", "content-disposition": 'attachment; filename="library.codex"' } })),
    )
}

beforeEach(() => {
  search = ""
  window.sessionStorage.clear()
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:test", revokeObjectURL: () => undefined }))
  // saveBlob clicks a download link; jsdom would try to navigate.
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined)
})

describe("ExportPanel", () => {
  it("sizes the whole collection and downloads it without an id list", async () => {
    const user = userEvent.setup()
    const mock = mockApi()
    renderWithProviders(<ExportPanel />)
    expect(await screen.findByText(/64 books/)).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /download \.codex/i }))
    await waitFor(() => expect(mock.callsTo("POST", "/api/v1/export")).toHaveLength(1))
    expect(mock.callsTo("POST", "/api/v1/export")[0].body).toEqual({ include_files: true, include_images: true })
    expect(await screen.findByText(/export saved as library\.codex/i)).toBeInTheDocument()
  })

  it("leaves digital copies out when the switch is off", async () => {
    const user = userEvent.setup()
    const mock = mockApi()
    renderWithProviders(<ExportPanel />)
    await screen.findByText(/64 books/)
    await user.click(screen.getByRole("switch", { name: /digital copies/i }))
    await user.click(screen.getByRole("button", { name: /download \.codex/i }))
    await waitFor(() => expect(mock.callsTo("POST", "/api/v1/export")).toHaveLength(1))
    expect(mock.callsTo("POST", "/api/v1/export")[0].body).toMatchObject({ include_files: false, include_images: true })
  })

  it("picks up the collection's hand-off, exports exactly those ids, and clears the hand-off", async () => {
    const user = userEvent.setup()
    window.sessionStorage.setItem(EXPORT_HANDOFF_KEY, JSON.stringify([{ id: "x1", title: "Hamlet", authors: ["Shakespeare"], cover_image_id: null, has_file: false }, { id: "x2", title: "Othello", authors: [], cover_image_id: null, has_file: true }]))
    search = "scope=selection"
    const mock = mockApi()
    renderWithProviders(<ExportPanel />)
    expect(await screen.findByText(/2 books chosen/i)).toBeInTheDocument()
    expect(window.sessionStorage.getItem(EXPORT_HANDOFF_KEY)).toBeNull()
    await user.click(screen.getByRole("button", { name: /download \.codex/i }))
    await waitFor(() => expect(mock.callsTo("POST", "/api/v1/export")).toHaveLength(1))
    expect(mock.callsTo("POST", "/api/v1/export")[0].body).toMatchObject({ ids: ["x1", "x2"] })
  })

  it("lets the owner remove a chosen book and refuses an empty selection", async () => {
    const user = userEvent.setup()
    window.sessionStorage.setItem(EXPORT_HANDOFF_KEY, JSON.stringify([{ id: "x1", title: "Hamlet", authors: [], cover_image_id: null, has_file: false }]))
    search = "scope=selection"
    mockApi()
    renderWithProviders(<ExportPanel />)
    await user.click(await screen.findByRole("button", { name: "Remove Hamlet" }))
    expect(await screen.findByText(/no books chosen yet/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /download \.codex/i })).toBeDisabled()
  })

  it("adds books from the picker to the selection", async () => {
    const user = userEvent.setup()
    search = "scope=selection"
    mockApi()
    renderWithProviders(<ExportPanel />)
    await user.click(await screen.findByLabelText("Include Dune"))
    expect(await screen.findByText(/1 book chosen/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /download \.codex/i })).toBeEnabled()
  })

  it("explains a failed export", async () => {
    const user = userEvent.setup()
    mockApi({ status: 500, json: { error: { code: "export_integrity_error", message: "The archive could not be built." } } })
    renderWithProviders(<ExportPanel />)
    await screen.findByText(/64 books/)
    await user.click(screen.getByRole("button", { name: /download \.codex/i }))
    expect(await screen.findByText(/the export did not finish/i)).toBeInTheDocument()
  })
})
