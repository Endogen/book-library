import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { OcrCancelled, createTesseractEngine } from "./ocr"

/** A fake tesseract worker that, like the real one, never answers a pending recognize once terminated. */
const fake = vi.hoisted(() => ({
  recognizeStarted: undefined as unknown as () => void,
  finish: undefined as unknown as (blocks: unknown) => void,
  terminate: undefined as unknown as ReturnType<typeof import("vitest").vi.fn>,
  created: 0,
}))

vi.mock("tesseract.js", () => ({
  OEM: { LSTM_ONLY: 1 },
  createWorker: () => {
    fake.created++
    return Promise.resolve({
      recognize: () =>
        new Promise((resolve) => {
          fake.finish = (blocks) => resolve({ data: { blocks } })
          fake.recognizeStarted()
        }),
      terminate: fake.terminate,
    })
  },
}))

const image = new Blob(["x"])
const oneLine = [{ paragraphs: [{ lines: [{ text: "Dune", confidence: 90, bbox: { y0: 10, y1: 50 } }] }] }]

let started: Promise<void>
beforeEach(() => {
  fake.created = 0
  fake.terminate = vi.fn(() => Promise.resolve())
  started = new Promise<void>((resolve) => (fake.recognizeStarted = resolve))
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline")))) // no self-hosted assets: tesseract defaults
})
afterEach(() => vi.useRealTimers())

describe("createTesseractEngine.recognize", () => {
  it("reads the lines of a picture", async () => {
    const engine = createTesseractEngine()
    const result = engine.recognize({ image })
    await started
    fake.finish(oneLine)
    await expect(result).resolves.toEqual([{ text: "Dune", confidence: 90, height: 40, top: 10 }])
    expect(fake.terminate).not.toHaveBeenCalled()
    engine.dispose()
  })

  it("is cancelled without starting a worker when already aborted", async () => {
    const engine = createTesseractEngine()
    const controller = new AbortController()
    controller.abort()
    await expect(engine.recognize({ image, signal: controller.signal })).rejects.toBeInstanceOf(OcrCancelled)
    expect(fake.created).toBe(0)
  })

  it("settles with a cancellation when aborted while reading, and frees the worker", async () => {
    const engine = createTesseractEngine()
    const controller = new AbortController()
    const result = engine.recognize({ image, signal: controller.signal })
    await started
    controller.abort()
    await expect(result).rejects.toBeInstanceOf(OcrCancelled)
    await vi.waitFor(() => expect(fake.terminate).toHaveBeenCalledTimes(1))
  })

  it("settles with a cancellation when aborted while the worker is still loading", async () => {
    const engine = createTesseractEngine()
    const controller = new AbortController()
    const result = engine.recognize({ image, signal: controller.signal })
    controller.abort()
    await expect(result).rejects.toBeInstanceOf(OcrCancelled)
    await vi.waitFor(() => expect(fake.terminate).toHaveBeenCalledTimes(1))
  })

  it("leaves no abort listener behind once the read is over", async () => {
    const engine = createTesseractEngine()
    const controller = new AbortController()
    const add = vi.spyOn(controller.signal, "addEventListener")
    const remove = vi.spyOn(controller.signal, "removeEventListener")
    const result = engine.recognize({ image, signal: controller.signal })
    await started
    fake.finish(oneLine)
    await result
    expect(add).toHaveBeenCalled()
    expect(remove).toHaveBeenCalledTimes(add.mock.calls.length)
    engine.dispose()
  })
})
