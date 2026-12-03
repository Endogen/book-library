import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { installFetchMock } from "@/test/fetch-mock"
import { useExportRun } from "./use-export-run"

const ZIP_HEADERS = { "content-type": "application/zip", "content-disposition": 'attachment; filename="library.codex"' }
const request = { include_files: true, include_images: true }

let saved: ReturnType<typeof vi.fn>

beforeEach(() => {
  window.localStorage.clear()
  saved = vi.fn(() => "blob:test")
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: saved, revokeObjectURL: () => undefined }))
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined)
})

afterEach(() => vi.restoreAllMocks())

/** A fetch that stays pending until `release()`, and ignores the abort signal like a stalled proxy would. */
function pendingExport() {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  let signal: AbortSignal | null | undefined
  const mock = installFetchMock().on("POST", "/api/v1/export", async (req) => {
    signal = req.init.signal
    await gate
    return { body: new Uint8Array([80, 75, 3, 4]), headers: ZIP_HEADERS }
  })
  return { mock, release, signal: () => signal }
}

describe("useExportRun", () => {
  it("aborts the request when the page is left and saves nothing even if the response arrives later", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const pending = pendingExport()
    const { result, unmount } = renderHook(() => useExportRun())
    act(() => void result.current.start(request, 3))
    await waitFor(() => expect(pending.mock.callsTo("POST", "/api/v1/export")).toHaveLength(1))

    unmount()
    expect(pending.signal()?.aborted).toBe(true)
    pending.release()
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(saved).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(errors).not.toHaveBeenCalled()
  })

  it("a cancel leaves no file and ends in the cancelled state", async () => {
    const pending = pendingExport()
    const { result } = renderHook(() => useExportRun())
    act(() => void result.current.start(request, 3))
    await waitFor(() => expect(result.current.run.status).toBe("running"))
    act(() => result.current.cancel())
    pending.release()
    await waitFor(() => expect(result.current.run.status).toBe("cancelled"))
    expect(saved).not.toHaveBeenCalled()
  })

  it("a superseded run cannot overwrite the state of the newer one", async () => {
    const first = pendingExport()
    const { result } = renderHook(() => useExportRun())
    act(() => void result.current.start(request, 3))
    await waitFor(() => expect(first.mock.callsTo("POST", "/api/v1/export")).toHaveLength(1))
    installFetchMock().on("POST", "/api/v1/export", () => ({ body: new Uint8Array([80, 75, 3, 4]), headers: ZIP_HEADERS }))
    act(() => void result.current.start(request, 3))
    await waitFor(() => expect(result.current.run.status).toBe("done"))
    first.release()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(result.current.run.status).toBe("done")
    expect(saved).toHaveBeenCalledTimes(1)
  })
})
