import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { checkBarcode } from "@/lib/isbn"
import { startScanLoop } from "./scan-loop"
import type { BarcodeDecoder, Frame, FrameSource } from "./types"

const frame = (tag: string): Frame => ({ data: new Uint8ClampedArray(tag.length), width: tag.length, height: 1 })

/** Frames are named by the code the fake decoder "sees"; "" means an empty view. */
function fixtureSource(views: string[]): FrameSource & { index: number; stopped: boolean } {
  const source = {
    index: 0,
    stopped: false,
    grab() {
      const view = views[Math.min(source.index++, views.length - 1)]
      return view === "null" ? null : frame(view)
    },
    stop() {
      source.stopped = true
    },
  }
  return source
}

/** Fake decoder: answers whatever the fixture view is at the source cursor. */
function tableDecoder(views: string[], source: { index: number }): BarcodeDecoder {
  return { decode: () => views[Math.min(source.index - 1, views.length - 1)] || null }
}

describe("scan loop", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  function run(views: string[], opts: { accept?: (raw: string) => string | null; cooldownMs?: number } = {}) {
    const source = fixtureSource(views.map((v) => v || "-"))
    const onCode = vi.fn()
    const onRejected = vi.fn()
    const loop = startScanLoop({ source, decoder: tableDecoder(views, source), onCode, onRejected, intervalMs: 100, now: () => Date.now(), ...opts })
    return { loop, onCode, onRejected, source }
  }

  it("reports a code once while it stays in view", () => {
    const { onCode, loop } = run(["9780441478125", "9780441478125", "9780441478125", "9780441478125"])
    vi.advanceTimersByTime(1000)
    expect(onCode).toHaveBeenCalledTimes(1)
    expect(onCode).toHaveBeenCalledWith("9780441478125")
    loop.stop()
  })

  it("reports a second, different code", () => {
    const { onCode, loop } = run(["9780441478125", "", "9780141439518"])
    vi.advanceTimersByTime(1000)
    expect(onCode.mock.calls.map((c) => c[0])).toEqual(["9780441478125", "9780141439518"])
    loop.stop()
  })

  it("fires again after the code was gone for longer than the cooldown", () => {
    const views = ["9780441478125", ...Array(30).fill(""), "9780441478125"]
    const { onCode, loop } = run(views, { cooldownMs: 1000 })
    vi.advanceTimersByTime(5000)
    expect(onCode).toHaveBeenCalledTimes(2)
    loop.stop()
  })

  it("rejects what accept refuses and tells the UI once", () => {
    const { onCode, onRejected, loop } = run(["9780441478126", "9780441478126", "9780441478126"], { accept: (raw) => checkBarcode(raw).code })
    vi.advanceTimersByTime(1000)
    expect(onCode).not.toHaveBeenCalled()
    expect(onRejected).toHaveBeenCalledTimes(1)
    loop.stop()
  })

  it("stops pulling frames after stop()", () => {
    const { loop, source } = run(["9780441478125"])
    vi.advanceTimersByTime(300)
    loop.stop()
    const taken = source.index
    vi.advanceTimersByTime(2000)
    expect(source.index).toBe(taken)
  })

  it("keeps running when the source has no frame yet", () => {
    const source = fixtureSource(["null", "null", "9780441478125"])
    const onCode = vi.fn()
    const dec: BarcodeDecoder = { decode: () => "9780441478125" }
    const loop = startScanLoop({ source, decoder: dec, onCode, intervalMs: 50 })
    vi.advanceTimersByTime(500)
    expect(onCode).toHaveBeenCalledTimes(1)
    loop.stop()
  })
})
