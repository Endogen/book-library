import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import type { BookSummary } from "@/lib/api/schemas"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { BulkDeleteDialog, BulkTagDialog } from "./bulk-dialogs"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))

const ids = (n: number) => Array.from({ length: n }, (_, i) => `book-${i + 1}`)

function deleteApi() {
  return installFetchMock().on("DELETE", /^\/api\/v1\/books\/[^/]+$/, { status: 204 })
}

describe("BulkDeleteDialog", () => {
  it("deletes a small selection after a plain confirmation", async () => {
    const user = userEvent.setup()
    const mock = deleteApi()
    const onDone = vi.fn()
    renderWithProviders(<BulkDeleteDialog open onOpenChange={() => undefined} ids={ids(3)} onDone={onDone} />)
    expect(screen.queryByLabelText(/type delete/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Delete 3" }))
    await waitFor(() => expect(mock.callsTo("DELETE", /books\//)).toHaveLength(3))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it("requires the typed phrase above ten books and sends nothing until it matches", async () => {
    const user = userEvent.setup()
    const mock = deleteApi()
    renderWithProviders(<BulkDeleteDialog open onOpenChange={() => undefined} ids={ids(11)} onDone={() => undefined} />)
    const confirm = screen.getByRole("button", { name: "Delete 11" })
    expect(confirm).toBeDisabled()
    await user.type(screen.getByLabelText(/to confirm/i), "delet")
    expect(confirm).toBeDisabled()
    await user.type(screen.getByLabelText(/to confirm/i), "e")
    expect(confirm).toBeDisabled() // lowercase does not match
    await user.clear(screen.getByLabelText(/to confirm/i))
    await user.type(screen.getByLabelText(/to confirm/i), "DELETE")
    expect(confirm).toBeEnabled()
    expect(mock.calls()).toHaveLength(0)
    await user.click(confirm)
    await waitFor(() => expect(mock.callsTo("DELETE", /books\//)).toHaveLength(11))
  })

  it("keeps the selection when the owner backs out", async () => {
    const user = userEvent.setup()
    const mock = deleteApi()
    const onDone = vi.fn()
    renderWithProviders(<BulkDeleteDialog open onOpenChange={() => undefined} ids={ids(2)} onDone={onDone} />)
    await user.click(screen.getByRole("button", { name: /keep them/i }))
    expect(mock.calls()).toHaveLength(0)
    expect(onDone).not.toHaveBeenCalled()
  })
})

const summary = (id: string, tags: string[]) => ({ id, title: id, authors: [], tags }) as unknown as BookSummary

describe("BulkTagDialog", () => {
  it("adds tags only to the books that do not have them yet", async () => {
    const user = userEvent.setup()
    const mock = installFetchMock().on("PATCH", /^\/api\/v1\/books\/[^/]+$/, (req) => ({ json: { id: req.url.pathname.split("/").pop(), title: "t", authors: [], tags: (req.body as { tags: string[] }).tags } }))
    const onDone = vi.fn()
    renderWithProviders(<BulkTagDialog open onOpenChange={() => undefined} books={[summary("a", ["gift"]), summary("b", ["signed"])]} onDone={onDone} />)
    await user.type(screen.getByLabelText("Tags"), "signed")
    await user.click(screen.getByRole("button", { name: /add tags/i }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    const patches = mock.callsTo("PATCH", /books\//)
    expect(patches).toHaveLength(1)
    expect(patches[0].url.pathname).toBe("/api/v1/books/a")
    expect(patches[0].body).toEqual({ tags: ["gift", "signed"] })
  })

  it("keeps both buttons disabled until a tag is typed", () => {
    renderWithProviders(<BulkTagDialog open onOpenChange={() => undefined} books={[summary("a", [])]} onDone={() => undefined} />)
    expect(screen.getByRole("button", { name: /add tags/i })).toBeDisabled()
    expect(screen.getByRole("button", { name: /remove tags/i })).toBeDisabled()
  })
})
