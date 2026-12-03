import { QueryClient } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { FIXTURE_BOOKS, toApiBook } from "../../../../../fixtures/books"
import { installFetchMock } from "@/test/fetch-mock"
import { testQueryClient } from "@/test/render"
import { exportVisibleColumns } from "./export-csv"

const csv = vi.hoisted(() => ({ downloadCsv: vi.fn() }))
vi.mock("./csv", async (importOriginal) => ({ ...(await importOriginal<typeof import("./csv")>()), downloadCsv: csv.downloadCsv }))

const books = FIXTURE_BOOKS.slice(0, 10).map(toApiBook)
const byId = new Map(FIXTURE_BOOKS.map((b) => [b.id, toApiBook(b)]))

/** Detail responses the test releases by hand, so a run can be stopped mid-way. */
function gatedDetails() {
  const gates: (() => void)[] = []
  const mock = installFetchMock().on("GET", /^\/api\/v1\/books\/[^/]+$/, async (req) => {
    await new Promise<void>((release) => gates.push(release))
    return { json: byId.get(decodeURIComponent(req.url.pathname.split("/").pop() ?? "")) }
  })
  return { mock, release: (count: number) => gates.splice(0, count).forEach((open) => open()) }
}

describe("exportVisibleColumns", () => {
  let client: QueryClient
  beforeEach(() => {
    csv.downloadCsv.mockClear()
    client = testQueryClient()
  })
  afterEach(() => vi.unstubAllGlobals())

  it("names the file with the local calendar date and saves it once every detail is in", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2024, 2, 18, 23, 30))
    installFetchMock().on("GET", /^\/api\/v1\/books\/[^/]+$/, (req) => ({ json: byId.get(decodeURIComponent(req.url.pathname.split("/").pop() ?? "")) }))
    try {
      await exportVisibleColumns(books, ["title", "notes"], "en", client)
    } finally {
      vi.useRealTimers()
    }
    expect(csv.downloadCsv).toHaveBeenCalledOnce()
    expect(csv.downloadCsv.mock.calls[0][0]).toBe("codex-books-2024-03-18.csv")
  })

  it("reports determinate progress, one step per book, from zero to the total", async () => {
    installFetchMock().on("GET", /^\/api\/v1\/books\/[^/]+$/, (req) => ({ json: byId.get(decodeURIComponent(req.url.pathname.split("/").pop() ?? "")) }))
    const steps: [number, number][] = []
    await exportVisibleColumns(books, ["title", "notes"], "en", client, { onProgress: (done, total) => steps.push([done, total]) })
    expect(steps[0]).toEqual([0, 10])
    expect(steps.at(-1)).toEqual([10, 10])
    expect(steps).toHaveLength(11)
  })

  it("cancelled mid-way: later books are never fetched, it rejects with an abort and no file is saved", async () => {
    const { mock, release } = gatedDetails()
    const controller = new AbortController()
    const run = exportVisibleColumns(books, ["title", "notes"], "en", client, { signal: controller.signal })
    await vi.waitFor(() => expect(mock.callsTo("GET", /books\/[^/]+$/)).toHaveLength(6))
    controller.abort()
    await expect(run).rejects.toMatchObject({ name: "AbortError" })
    release(6)
    await new Promise((r) => setTimeout(r, 20))
    expect(mock.callsTo("GET", /books\/[^/]+$/)).toHaveLength(6)
    expect(csv.downloadCsv).not.toHaveBeenCalled()
  })

  it("an abort that arrives after the last fetch still saves nothing", async () => {
    const controller = new AbortController()
    installFetchMock().on("GET", /^\/api\/v1\/books\/[^/]+$/, (req) => {
      if (req.url.pathname.endsWith(books[books.length - 1].id)) controller.abort()
      return { json: byId.get(decodeURIComponent(req.url.pathname.split("/").pop() ?? "")) }
    })
    await expect(exportVisibleColumns(books, ["title", "notes"], "en", client, { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" })
    expect(csv.downloadCsv).not.toHaveBeenCalled()
  })

  it("columns that need no detail make no request and still honour an abort", async () => {
    const mock = installFetchMock()
    const controller = new AbortController()
    controller.abort()
    await expect(exportVisibleColumns(books, ["title"], "en", client, { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" })
    expect(mock.calls()).toHaveLength(0)
    expect(csv.downloadCsv).not.toHaveBeenCalled()
  })

  it("surfaces the first failed fetch", async () => {
    installFetchMock().on("GET", /^\/api\/v1\/books\//, { status: 500, json: { error: { code: "internal_error", message: "The database is away." } } })
    await expect(exportVisibleColumns(books, ["title", "notes"], "en", client)).rejects.toThrow("The database is away.")
    expect(csv.downloadCsv).not.toHaveBeenCalled()
  })
})
