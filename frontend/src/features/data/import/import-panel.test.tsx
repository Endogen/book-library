import { act, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { installFakeXhr } from "@/test/fake-xhr"
import { renderWithProviders } from "@/test/render"
import { chooseOption } from "@/test/select"
import { ImportPanel } from "./import-panel"

const dryRun = (extra: object = {}) => ({
  dry_run: true,
  imported: 2,
  updated: 0,
  skipped: 1,
  conflicts: [],
  errors: [],
  warnings: [],
  items_preview: [
    { line: 1, title: "Dune", authors: ["Frank Herbert"], barcode: "9780441013593", action: "import" },
    { line: 2, title: "Emma", authors: ["Jane Austen"], barcode: null, action: "import" },
    { line: 3, title: "Ulysses", authors: ["James Joyce"], barcode: null, action: "skip" },
  ],
  ...extra,
})

const archive = () => new File(["PK"], "library.codex", { type: "application/zip" })

async function choose(user: ReturnType<typeof userEvent.setup>, file: File) {
  await user.upload(screen.getByLabelText(/choose a \.codex file to import/i), file)
}

describe("ImportPanel (codex)", () => {
  it("rejects a file with the wrong extension and uploads nothing", async () => {
    const user = userEvent.setup({ applyAccept: false })
    const xhr = installFakeXhr()
    renderWithProviders(<ImportPanel kind="codex" />)
    await choose(user, new File(["x"], "notes.txt"))
    expect(await screen.findByRole("alert")).toHaveTextContent(/not a \.codex archive/i)
    expect(xhr.requests()).toHaveLength(0)
  })

  it("offers no import until a dry run has been shown, then imports for real", async () => {
    const user = userEvent.setup()
    const xhr = installFakeXhr()
    renderWithProviders(<ImportPanel kind="codex" />)
    await choose(user, archive())

    expect(screen.queryByRole("button", { name: /^import \d/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /preview the import/i }))
    expect(xhr.requests()).toHaveLength(1)
    expect(xhr.last().field("dry_run")).toBe("true")
    expect(xhr.last().field("strategy")).toBe("skip")
    act(() => xhr.last().reply(200, dryRun()))

    expect(await screen.findByText(/this would add 2 books and skip 1/i)).toBeInTheDocument()
    expect(screen.getByText("Dune")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /import 2 books/i }))
    expect(xhr.requests()).toHaveLength(2)
    expect(xhr.last().field("dry_run")).toBe("false")
    act(() => xhr.last().reply(200, dryRun({ dry_run: false, items_preview: null })))

    expect(await screen.findByText(/imported 2 books and skipped 1/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /import another file/i })).toBeInTheDocument()
  })

  it("throws the preview away when an option changes", async () => {
    const user = userEvent.setup()
    const xhr = installFakeXhr()
    renderWithProviders(<ImportPanel kind="codex" />)
    await choose(user, archive())
    await user.click(screen.getByRole("button", { name: /preview the import/i }))
    act(() => xhr.last().reply(200, dryRun()))
    expect(await screen.findByRole("button", { name: /import 2 books/i })).toBeInTheDocument()

    await user.click(screen.getByLabelText(/update existing/i))
    await waitFor(() => expect(screen.queryByRole("button", { name: /import 2 books/i })).not.toBeInTheDocument())
    expect(screen.getByRole("button", { name: /preview the import/i })).toBeEnabled()
  })

  it("passes include_settings only when asked", async () => {
    const user = userEvent.setup()
    const xhr = installFakeXhr()
    renderWithProviders(<ImportPanel kind="codex" />)
    await choose(user, archive())
    await user.click(screen.getByRole("switch", { name: /restore settings and providers/i }))
    await user.click(screen.getByRole("button", { name: /preview the import/i }))
    expect(xhr.last().field("include_settings")).toBe("true")
  })

  it("cannot confirm a preview that would change nothing", async () => {
    const user = userEvent.setup()
    const xhr = installFakeXhr()
    renderWithProviders(<ImportPanel kind="codex" />)
    await choose(user, archive())
    await user.click(screen.getByRole("button", { name: /preview the import/i }))
    act(() => xhr.last().reply(200, dryRun({ imported: 0, skipped: 3 })))
    expect(await screen.findByRole("button", { name: /nothing to import/i })).toBeDisabled()
  })

  it("shows the server's message when the file is not a valid archive", async () => {
    const user = userEvent.setup()
    const xhr = installFakeXhr()
    renderWithProviders(<ImportPanel kind="codex" />)
    await choose(user, archive())
    await user.click(screen.getByRole("button", { name: /preview the import/i }))
    act(() => xhr.last().reply(422, { error: { code: "invalid_archive", message: "This is not a Codex archive." } }))
    expect(await screen.findByText(/this is not a codex archive/i)).toBeInTheDocument()
    // The wizard stays usable: the owner can pick another file.
    expect(screen.getByRole("button", { name: /preview the import/i })).toBeEnabled()
  })
})

describe("ImportPanel progress", () => {
  it("shows a determinate bar while the size is known and no percentage when the browser cannot tell", async () => {
    const user = userEvent.setup()
    const xhr = installFakeXhr()
    renderWithProviders(<ImportPanel kind="codex" />)
    await choose(user, archive())
    await user.click(screen.getByRole("button", { name: /preview the import/i }))
    act(() => xhr.last().upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 200 }))
    expect(screen.getByRole("progressbar", { name: /checking the file/i })).toHaveAttribute("aria-valuenow", "25")
    expect(screen.getByText(/uploading 50 b of 200 b/i)).toBeInTheDocument()
    act(() => xhr.last().upload.onprogress?.({ lengthComputable: false, loaded: 80, total: 0 }))
    expect(screen.getByRole("progressbar", { name: /checking the file/i })).not.toHaveAttribute("aria-valuenow")
    expect(screen.getByText(/^uploading…$/i)).toBeInTheDocument()
    act(() => xhr.last().upload.onprogress?.({ lengthComputable: true, loaded: 200, total: 200 }))
    expect(screen.getByText(/upload complete/i)).toBeInTheDocument()
  })

  it("keeps Cancel while the server works on a dry run, but drops it once the real import's upload is through", async () => {
    const user = userEvent.setup()
    const xhr = installFakeXhr()
    renderWithProviders(<ImportPanel kind="codex" />)
    await choose(user, archive())
    await user.click(screen.getByRole("button", { name: /preview the import/i }))
    act(() => xhr.last().upload.onprogress?.({ lengthComputable: true, loaded: 200, total: 200 }))
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument()
    act(() => xhr.last().reply(200, dryRun()))

    await user.click(await screen.findByRole("button", { name: /import 2 books/i }))
    act(() => xhr.last().upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 200 }))
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument()
    act(() => xhr.last().upload.onprogress?.({ lengthComputable: true, loaded: 200, total: 200 }))
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument()
  })

  it("still refreshes the library when a real import is aborted while the server works on it", async () => {
    const user = userEvent.setup()
    const xhr = installFakeXhr()
    const { client, unmount } = renderWithProviders(<ImportPanel kind="codex" />)
    await choose(user, archive())
    await user.click(screen.getByRole("button", { name: /preview the import/i }))
    act(() => xhr.last().reply(200, dryRun()))
    await user.click(await screen.findByRole("button", { name: /import 2 books/i }))
    act(() => xhr.last().upload.onprogress?.({ lengthComputable: true, loaded: 200, total: 200 }))
    const invalidate = vi.spyOn(client, "invalidateQueries")
    unmount()
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["books"] }))
  })
})

describe("ImportPanel leaving the page", () => {
  it.each([
    ["a dry run", false],
    ["the real import", true],
  ])("aborts %s in flight on unmount and ignores whatever the server answers later", async (_name, real) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const user = userEvent.setup()
    const xhr = installFakeXhr()
    const { unmount } = renderWithProviders(<ImportPanel kind="codex" />)
    await choose(user, archive())
    await user.click(screen.getByRole("button", { name: /preview the import/i }))
    if (real) {
      act(() => xhr.last().reply(200, dryRun()))
      await user.click(await screen.findByRole("button", { name: /import 2 books/i }))
    }
    const inFlight = xhr.last()
    const abort = vi.spyOn(inFlight, "abort")

    unmount()
    expect(abort).toHaveBeenCalledOnce()
    inFlight.reply(200, dryRun())
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })
})

describe("ImportPanel (csv)", () => {
  it("posts to the CSV endpoint with the chosen source and links the template", async () => {
    const user = userEvent.setup()
    const xhr = installFakeXhr()
    renderWithProviders(<ImportPanel kind="csv" />)
    expect(screen.getByRole("link", { name: /download the csv template/i })).toHaveAttribute("href", "/api/v1/import/csv/template")
    await user.upload(screen.getByLabelText(/choose a csv file to import/i), new File(["Title\nDune"], "books.csv", { type: "text/csv" }))
    await chooseOption(user, /file format/i, "Goodreads export")
    await user.click(screen.getByRole("button", { name: /preview the import/i }))
    expect(xhr.last().url).toMatch(/\/import\/csv$/)
    expect(xhr.last().field("source")).toBe("goodreads")
    expect(xhr.last().field("dry_run")).toBe("true")
  })
})
