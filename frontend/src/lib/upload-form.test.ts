import { afterEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"
import { postForm, type UploadProgress } from "./upload"

class FakeXhr {
  static last: FakeXhr
  upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  status = 200
  responseText = ""
  withCredentials = false
  headers: Record<string, string> = {}
  sent: unknown
  open = vi.fn()
  constructor() {
    FakeXhr.last = this
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v
  }
  send(body: unknown) {
    this.sent = body
  }
  abort() {
    this.onabort?.()
  }
  reply(status: number, body: unknown) {
    this.status = status
    this.responseText = JSON.stringify(body)
    this.onload?.()
  }
}

const schema = z.object({ imported: z.number() })

afterEach(() => vi.unstubAllGlobals())

describe("postForm", () => {
  it("posts the form with credentials and reports upload then processing phases", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const seen: UploadProgress[] = []
    const form = new FormData()
    const promise = postForm({ path: "/import", form, schema, onProgress: (p) => seen.push(p) })
    const xhr = FakeXhr.last
    expect(xhr.open).toHaveBeenCalledWith("POST", expect.stringMatching(/\/api\/v1\/import$/))
    expect(xhr.withCredentials).toBe(true)
    expect(xhr.sent).toBe(form)
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 })
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 })
    xhr.reply(200, { imported: 3 })
    await expect(promise).resolves.toEqual({ imported: 3 })
    expect(seen.map((p) => p.phase)).toEqual(["uploading", "processing"])
    expect(seen.map((p) => p.fraction)).toEqual([0.5, 1])
  })

  it("turns an error envelope into an ApiError", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const promise = postForm({ path: "/import", form: new FormData(), schema })
    FakeXhr.last.reply(422, { error: { code: "invalid_archive", message: "Not a Codex archive" } })
    await expect(promise).rejects.toMatchObject({ status: 422, code: "invalid_archive", message: "Not a Codex archive" })
  })

  it("rejects with invalid_response when the body does not match the schema", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const promise = postForm({ path: "/import", form: new FormData(), schema })
    FakeXhr.last.reply(200, { nope: true })
    await expect(promise).rejects.toMatchObject({ code: "invalid_response" })
  })

  it("aborts the request when the signal fires", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    const controller = new AbortController()
    const promise = postForm({ path: "/import", form: new FormData(), schema, signal: controller.signal })
    controller.abort()
    await expect(promise).rejects.toMatchObject({ name: "AbortError" })
  })

  it("does not start an upload for a signal that is already cancelled", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
    FakeXhr.last = undefined as unknown as FakeXhr
    const promise = postForm({ path: "/import", form: new FormData(), schema, signal: AbortSignal.abort() })
    await expect(promise).rejects.toMatchObject({ name: "AbortError" })
    expect(FakeXhr.last).toBeUndefined()
  })
})
