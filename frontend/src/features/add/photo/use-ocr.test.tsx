import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import type { OcrLine } from "./guess"
import { OcrCancelled, type OcrEngine, type OcrProgress, type OcrRequest } from "./ocr"
import { OcrProvider } from "./ocr-services"
import { useOcr } from "./use-ocr"

vi.mock("./prep", () => ({ prepareForOcr: (blob: Blob) => Promise.resolve(blob) }))

const lines: OcrLine[] = [
  { text: "DUNE", confidence: 95, height: 80, top: 10 },
  { text: "Frank Herbert", confidence: 90, height: 30, top: 200 },
]

/** An engine the test drives by hand; like the real one it rejects with OcrCancelled on abort unless told to ignore it. */
function scriptedEngine(honourAbort = true) {
  const requests: OcrRequest[] = []
  let finish = (_: OcrLine[]) => undefined as void
  let fail = (_: Error) => undefined as void
  const engine: OcrEngine = {
    recognize: (request) =>
      new Promise<OcrLine[]>((resolve, reject) => {
        requests.push(request)
        finish = resolve
        fail = reject
        if (honourAbort) request.signal?.addEventListener("abort", () => reject(new OcrCancelled()))
      }),
    dispose: vi.fn(),
  }
  return { engine, requests, finish: (l: OcrLine[]) => finish(l), fail: (e: Error) => fail(e) }
}

function setup(honourAbort = true) {
  const script = scriptedEngine(honourAbort)
  const wrapper = ({ children }: { children: ReactNode }) => <OcrProvider engine={script.engine}>{children}</OcrProvider>
  return { script, ...renderHook(() => useOcr(), { wrapper }) }
}
const photo = new Blob(["jpeg"])

describe("useOcr", () => {
  it("runs, reports progress and ends with a guess", async () => {
    const { result, script } = setup()
    expect(result.current.state).toEqual({ status: "idle" })
    let done!: Promise<void>
    act(() => void (done = result.current.run(photo)))
    expect(result.current.state).toEqual({ status: "running", progress: { phase: "loading", fraction: null } })
    await waitFor(() => expect(script.requests).toHaveLength(1))
    const progress: OcrProgress = { phase: "reading", fraction: 0.5 }
    act(() => script.requests[0].onProgress?.(progress))
    expect(result.current.state).toEqual({ status: "running", progress })
    await act(async () => {
      script.finish(lines)
      await done
    })
    expect(result.current.state).toMatchObject({ status: "done", guess: { title: "DUNE", author: "Frank Herbert" } })
  })

  it("goes back to idle when cancelled, and a cancelled read is not an error", async () => {
    const { result, script } = setup()
    let done!: Promise<void>
    act(() => void (done = result.current.run(photo)))
    await waitFor(() => expect(script.requests).toHaveLength(1))
    act(() => result.current.cancel())
    expect(script.requests[0].signal?.aborted).toBe(true)
    await act(async () => void (await done))
    expect(result.current.state).toEqual({ status: "idle" })
  })

  it("ignores a late answer from an engine that does not honour the abort", async () => {
    const { result, script } = setup(false)
    let done!: Promise<void>
    act(() => void (done = result.current.run(photo)))
    await waitFor(() => expect(script.requests).toHaveLength(1))
    act(() => result.current.cancel())
    await act(async () => {
      script.finish(lines)
      await done
    })
    expect(result.current.state).toEqual({ status: "idle" })
  })

  it("aborts the previous read when a new one starts", async () => {
    const { result, script } = setup()
    act(() => void result.current.run(photo))
    await waitFor(() => expect(script.requests).toHaveLength(1))
    act(() => void result.current.run(photo))
    await waitFor(() => expect(script.requests).toHaveLength(2))
    expect(script.requests[0].signal?.aborted).toBe(true)
    expect(script.requests[1].signal?.aborted).toBe(false)
  })

  it("shows the engine's message when reading fails", async () => {
    const { result, script } = setup()
    let done!: Promise<void>
    act(() => void (done = result.current.run(photo)))
    await waitFor(() => expect(script.requests).toHaveLength(1))
    await act(async () => {
      script.fail(new Error("Model failed to load."))
      await done
    })
    expect(result.current.state).toEqual({ status: "error", message: "Model failed to load." })
  })

  it("aborts a running read on unmount", async () => {
    const { result, script, unmount } = setup()
    act(() => void result.current.run(photo))
    await waitFor(() => expect(script.requests).toHaveLength(1))
    unmount()
    expect(script.requests[0].signal?.aborted).toBe(true)
  })
})
