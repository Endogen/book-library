import { screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { FIXTURE_BOOKS, toApiBook } from "../../../../../fixtures/books"
import { installFetchMock } from "@/test/fetch-mock"
import { renderWithProviders } from "@/test/render"
import { DEFAULT_CONFIG } from "./column-config"
import { ListToolbar } from "./ListToolbar"

const csv = vi.hoisted(() => ({ downloadCsv: vi.fn() }))
vi.mock("./csv", async (importOriginal) => ({ ...(await importOriginal<typeof import("./csv")>()), downloadCsv: csv.downloadCsv }))

const books = FIXTURE_BOOKS.slice(0, 3).map(toApiBook)
const byId = new Map(FIXTURE_BOOKS.map((b) => [b.id, toApiBook(b)]))
// Notes is not in the list payload, so exporting it means fetching every book.
const config = { ...DEFAULT_CONFIG, columns: ["title", "notes"] }
const exportButton = () => screen.getByRole("button", { name: /Export .* as CSV/ })
const show = () => renderWithProviders(<ListToolbar books={books} config={config} dispatch={() => undefined} locale="en" cards={false} />)

/** Detail responses the test lets through one at a time. */
function gatedDetails() {
  const gates: (() => void)[] = []
  const mock = installFetchMock().on("GET", /^\/api\/v1\/books\/[^/]+$/, async (req) => {
    await new Promise<void>((release) => gates.push(release))
    return { json: byId.get(decodeURIComponent(req.url.pathname.split("/").pop() ?? "")) }
  })
  return { mock, release: (count: number) => gates.splice(0, count).forEach((open) => open()), waiting: () => gates.length }
}

describe("ListToolbar CSV export", () => {
  beforeEach(() => csv.downloadCsv.mockClear())
  afterEach(() => vi.unstubAllGlobals())

  it("tells the owner when the books behind a column cannot be fetched, instead of failing silently", async () => {
    installFetchMock().on("GET", /^\/api\/v1\/books\//, { status: 500, json: { error: { code: "internal_error", message: "The database is away." } } })
    show()
    await userEvent.click(exportButton())
    expect(await screen.findByRole("alert")).toHaveTextContent(/The CSV export did not finish.*The database is away\./)
    expect(exportButton()).toBeEnabled()
    expect(csv.downloadCsv).not.toHaveBeenCalled()
  })

  it("shows determinate progress in books, saves when done and clears the progress", async () => {
    const { release, waiting } = gatedDetails()
    show()
    await userEvent.click(exportButton())
    expect(await screen.findByText("0 of 3 books")).toBeInTheDocument()
    expect(screen.getByRole("progressbar", { name: /export progress/i })).toHaveAttribute("aria-valuenow", "0")
    await vi.waitFor(() => expect(waiting()).toBe(3))
    release(1)
    expect(await screen.findByText("1 of 3 books")).toBeInTheDocument()
    expect(screen.getByRole("progressbar", { name: /export progress/i })).toHaveAttribute("aria-valuenow", "33")
    release(2)
    await vi.waitFor(() => expect(csv.downloadCsv).toHaveBeenCalledOnce())
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
    expect(exportButton()).toBeEnabled()
  })

  it("cannot be started twice while it runs", async () => {
    const { mock, release } = gatedDetails()
    show()
    await userEvent.click(exportButton())
    expect(await screen.findByRole("progressbar")).toBeInTheDocument()
    expect(exportButton()).toBeDisabled()
    await userEvent.click(exportButton())
    release(3)
    await vi.waitFor(() => expect(csv.downloadCsv).toHaveBeenCalledOnce())
    expect(mock.callsTo("GET", /books\/[^/]+$/)).toHaveLength(3)
  })

  it("Cancel stops the export: nothing is saved and the owner is told so", async () => {
    const { release } = gatedDetails()
    show()
    await userEvent.click(exportButton())
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }))
    expect(await screen.findByText(/CSV export cancelled\. Nothing was saved\./)).toBeInTheDocument()
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument()
    expect(exportButton()).toBeEnabled()
    release(3)
    await new Promise((r) => setTimeout(r, 20))
    expect(csv.downloadCsv).not.toHaveBeenCalled()
  })

  it("leaving the page cancels the export, so no file is saved later", async () => {
    const { release, waiting } = gatedDetails()
    const { unmount } = show()
    await userEvent.click(exportButton())
    await vi.waitFor(() => expect(waiting()).toBe(3))
    unmount()
    release(3)
    await new Promise((r) => setTimeout(r, 20))
    expect(csv.downloadCsv).not.toHaveBeenCalled()
  })
})
