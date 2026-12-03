import { describe, expect, it, vi } from "vitest"
import { ApiError } from "./api/errors"
import { sizeProblem, uploadFile, uploadLimit, type UploadProgress } from "./upload"

type Reply = { status: number; body?: unknown } | "network"

interface FakeXhr {
  upload: { onprogress?: (e: ProgressEvent) => void }
  status: number
  responseText: string
  withCredentials: boolean
  onload?: (e: ProgressEvent) => void
  onerror?: (e: ProgressEvent) => void
  onabort?: (e: ProgressEvent) => void
  open(method: string, url: string): void
  setRequestHeader(): void
  abort(): void
  send(): void
}

/** A scripted XMLHttpRequest: each `send` plays the next reply. */
function fakeXhrFactory(replies: Reply[], progress: [number, number, boolean?][] = []) {
  const log: { method?: string; url?: string; sent: number } = { sent: 0 }
  const make = () => {
    const xhr: FakeXhr = {
      upload: {},
      status: 0,
      responseText: "",
      withCredentials: false,
      open(method: string, url: string) {
        log.method = method
        log.url = url
      },
      setRequestHeader() {},
      abort() {
        xhr.onabort?.(new ProgressEvent("abort"))
      },
      send() {
        const reply = replies[log.sent++]
        queueMicrotask(() => {
          for (const [loaded, total, computable = true] of progress) xhr.upload.onprogress?.({ loaded, total, lengthComputable: computable } as ProgressEvent)
          if (reply === "network") return xhr.onerror?.(new ProgressEvent("error"))
          xhr.status = reply.status
          xhr.responseText = reply.body === undefined ? "" : JSON.stringify(reply.body)
          xhr.onload?.(new ProgressEvent("load"))
        })
      },
    }
    return xhr as unknown as XMLHttpRequest
  }
  return { make, log }
}

const blob = (size = 10) => new Blob([new Uint8Array(size)], { type: "image/png" })

describe("uploadFile", () => {
  it("posts multipart to /api/v1 and resolves with the body, reporting progress", async () => {
    const { make, log } = fakeXhrFactory([{ status: 201, body: { id: "img-1" } }], [[50, 100], [100, 100]])
    const onProgress = vi.fn()
    const result = await uploadFile<{ id: string }>({ path: "/images", file: blob(), createXhr: make, onProgress })
    expect(result).toEqual({ id: "img-1" })
    expect(log).toMatchObject({ method: "POST", url: "/api/v1/images" })
    expect(onProgress).toHaveBeenLastCalledWith({ phase: "processing", loaded: 100, total: 100, fraction: 1 })
  })

  it("reports progress as unknown, not as a percentage, when the browser cannot tell the size", async () => {
    const { make } = fakeXhrFactory([{ status: 200, body: {} }], [[30, 0, false]])
    const seen: UploadProgress[] = []
    await uploadFile({ path: "/images", file: blob(), createXhr: make, onProgress: (p) => seen.push(p) })
    expect(seen[0]).toEqual({ phase: "uploading", loaded: 30, total: 0, fraction: null })
  })

  it("retries a network failure and a 503, then succeeds", async () => {
    const { make, log } = fakeXhrFactory(["network", { status: 503 }, { status: 200, body: { ok: true } }])
    await expect(uploadFile({ path: "/images", file: blob(), createXhr: make, backoff: () => 0 })).resolves.toEqual({ ok: true })
    expect(log.sent).toBe(3)
  })

  it("does not retry a 422 and surfaces the API envelope", async () => {
    const { make, log } = fakeXhrFactory([{ status: 422, body: { error: { code: "unsupported_image", message: "Not an image" } } }])
    await expect(uploadFile({ path: "/images", file: blob(), createXhr: make })).rejects.toMatchObject({ code: "unsupported_image", status: 422 })
    expect(log.sent).toBe(1)
  })

  it("gives up after the retry budget", async () => {
    const { make } = fakeXhrFactory(["network", "network", "network"])
    await expect(uploadFile({ path: "/images", file: blob(), createXhr: make, backoff: () => 0, retries: 2 })).rejects.toBeInstanceOf(ApiError)
  })

  it("rejects an oversized file before sending a byte", async () => {
    const { make, log } = fakeXhrFactory([])
    await expect(uploadFile({ path: "/images", file: blob(2048), maxBytes: 1024, createXhr: make })).rejects.toMatchObject({ status: 413 })
    expect(log.sent).toBe(0)
  })

  it("learns the server limit from a 413", async () => {
    const { make } = fakeXhrFactory([{ status: 413, body: { error: { code: "payload_too_large", message: "Too large", details: { max_bytes: 5_000_000 } } } }])
    await expect(uploadFile({ path: "/books/1/files", file: blob(), createXhr: make })).rejects.toMatchObject({ status: 413 })
    expect(uploadLimit()).toBe(5_000_000)
    expect(sizeProblem(blob(6_000_000))).toContain("limit")
  })

  it("can be cancelled", async () => {
    const controller = new AbortController()
    const { make } = fakeXhrFactory([{ status: 200, body: {} }])
    const xhrs: XMLHttpRequest[] = []
    const factory = () => {
      const x = make()
      x.send = () => undefined
      xhrs.push(x)
      return x
    }
    const pending = uploadFile({ path: "/images", file: blob(), createXhr: factory, signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: "AbortError" })
  })

  it("rejects at once for a signal that is already cancelled (an unsent XHR fires no abort event) and never sends", async () => {
    const { make, log } = fakeXhrFactory([{ status: 200, body: {} }])
    const factory = () => {
      const x = make()
      x.abort = () => undefined // like a real XHR that has not been sent
      return x
    }
    await expect(uploadFile({ path: "/images", file: blob(), createXhr: factory, signal: AbortSignal.abort() })).rejects.toMatchObject({ name: "AbortError" })
    expect(log.sent).toBe(0)
  })
})
