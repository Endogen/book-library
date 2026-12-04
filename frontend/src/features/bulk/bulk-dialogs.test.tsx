import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { toast } from "sonner"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { BulkDeleteDialog, BulkTagDialog } from "./bulk-dialogs"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))

beforeEach(() => vi.clearAllMocks())

const ids = (n: number) => Array.from({ length: n }, (_, i) => `book-${i + 1}`)

function deleteApi() {
  return installFetchMock().on("POST", "/api/v1/books/bulk/delete", (req) => ({ json: { deleted: (req.body as { ids: string[] }).ids.length, missing: [] } }))
}
const deletedIds = (mock: ReturnType<typeof deleteApi>) => mock.callsTo("POST", /bulk\/delete/).flatMap((call) => (call.body as { ids: string[] }).ids)

describe("BulkDeleteDialog", () => {
  it("deletes a small selection after a plain confirmation, in one request", async () => {
    const user = userEvent.setup()
    const mock = deleteApi()
    const onDone = vi.fn()
    renderWithProviders(<BulkDeleteDialog open onOpenChange={() => undefined} ids={ids(3)} onDone={onDone} />)
    expect(screen.queryByLabelText(/type delete/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Delete 3" }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(mock.callsTo("POST", /bulk\/delete/)).toHaveLength(1)
    expect(deletedIds(mock)).toEqual(ids(3))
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
    await waitFor(() => expect(deletedIds(mock)).toEqual(ids(11)))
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

function tagApi(reply = { changed: 2, unchanged: 0, missing: [] as string[] }) {
  return installFetchMock().on("POST", "/api/v1/books/bulk/tags", { json: reply })
}

describe("BulkDeleteDialog with a whole filtered result", () => {
  it("shows the true count and sends every id, loaded or not", async () => {
    const user = userEvent.setup()
    const mock = deleteApi()
    renderWithProviders(<BulkDeleteDialog open onOpenChange={() => undefined} ids={ids(1234)} onDone={() => undefined} />)
    expect(screen.getByRole("heading", { name: "Delete 1234 books?" })).toBeInTheDocument()
    await user.type(screen.getByLabelText(/to confirm/i), "DELETE")
    await user.click(screen.getByRole("button", { name: "Delete 1234" }))
    await waitFor(() => expect(deletedIds(mock)).toHaveLength(1234))
    expect(mock.callsTo("POST", /bulk\/delete/)).toHaveLength(1)
  })

  it("keeps the selection when the server refuses", async () => {
    const user = userEvent.setup()
    installFetchMock().on("POST", "/api/v1/books/bulk/delete", { status: 500, json: { error: { code: "boom", message: "Database down" } } })
    const onDone = vi.fn()
    renderWithProviders(<BulkDeleteDialog open onOpenChange={() => undefined} ids={ids(2)} onDone={onDone} />)
    await user.click(screen.getByRole("button", { name: "Delete 2" }))
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(onDone).not.toHaveBeenCalled()
  })
})

describe("BulkTagDialog", () => {
  it("sends one bulk edit for every selected id and lets the server decide what changes", async () => {
    const user = userEvent.setup()
    const mock = tagApi({ changed: 1, unchanged: 1, missing: [] })
    const onDone = vi.fn()
    renderWithProviders(<BulkTagDialog open onOpenChange={() => undefined} ids={["a", "b"]} onDone={onDone} />)
    await user.type(screen.getByLabelText("Tags"), "signed, Gift")
    await user.click(screen.getByRole("button", { name: /add tags/i }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    const calls = mock.callsTo("POST", /bulk\/tags/)
    expect(calls).toHaveLength(1)
    expect(calls[0].body).toEqual({ ids: ["a", "b"], add: ["signed", "Gift"], remove: [] })
    expect(toast.success).toHaveBeenCalledWith("Tagged 1 book. 1 already matched.")
  })

  it("removes tags the same way", async () => {
    const user = userEvent.setup()
    const mock = tagApi()
    renderWithProviders(<BulkTagDialog open onOpenChange={() => undefined} ids={["a", "b"]} onDone={() => undefined} />)
    await user.type(screen.getByLabelText("Tags"), "gift")
    await user.click(screen.getByRole("button", { name: /remove tags/i }))
    await waitFor(() => expect(mock.callsTo("POST", /bulk\/tags/)).toHaveLength(1))
    expect(mock.callsTo("POST", /bulk\/tags/)[0].body).toEqual({ ids: ["a", "b"], add: [], remove: ["gift"] })
  })

  it("keeps both buttons disabled until a tag is typed", () => {
    renderWithProviders(<BulkTagDialog open onOpenChange={() => undefined} ids={["a"]} onDone={() => undefined} />)
    expect(screen.getByRole("button", { name: /add tags/i })).toBeDisabled()
    expect(screen.getByRole("button", { name: /remove tags/i })).toBeDisabled()
  })
})
