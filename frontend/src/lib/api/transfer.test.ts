import { describe, expect, it, vi } from "vitest"
import { filenameFromDisposition, readBodyWithProgress, type TransferProgress } from "./transfer"

function streamOf(chunks: Uint8Array[], headers: Record<string, string> = {}): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
  return new Response(stream, { headers })
}

describe("readBodyWithProgress", () => {
  it("reports cumulative bytes against Content-Length and returns the whole body", async () => {
    const seen: TransferProgress[] = []
    const res = streamOf([new Uint8Array(4), new Uint8Array(6)], { "content-length": "10" })
    const blob = await readBodyWithProgress(res, (p) => seen.push(p))
    expect(blob.size).toBe(10)
    expect(seen).toEqual([
      { loaded: 4, total: 10 },
      { loaded: 10, total: 10 },
    ])
  })

  it("reports an unknown total when the server sends no Content-Length", async () => {
    const seen: TransferProgress[] = []
    await readBodyWithProgress(streamOf([new Uint8Array(3)]), (p) => seen.push(p))
    expect(seen).toEqual([{ loaded: 3, total: null }])
  })

  it("stops reading and rejects with an AbortError when the signal fires", async () => {
    const controller = new AbortController()
    const res = streamOf([new Uint8Array(2), new Uint8Array(2)])
    const onProgress = vi.fn(() => controller.abort())
    await expect(readBodyWithProgress(res, onProgress, controller.signal)).rejects.toMatchObject({ name: "AbortError" })
    expect(onProgress).toHaveBeenCalledTimes(1)
  })

  it("falls back to arrayBuffer when the response has no readable body", async () => {
    const res = new Response(null)
    const blob = await readBodyWithProgress(res)
    expect(blob.size).toBe(0)
  })
})

describe("filenameFromDisposition", () => {
  it.each([
    ['attachment; filename="codex-export-2026-12-02.codex"', "codex-export-2026-12-02.codex"],
    ["attachment; filename=plain.codex", "plain.codex"],
    ["attachment; filename*=UTF-8''caf%C3%A9.codex", "café.codex"],
  ])("reads %s", (header, expected) => {
    expect(filenameFromDisposition(header, "fallback.codex")).toBe(expected)
  })

  it("uses the fallback when the header is missing or has no name", () => {
    expect(filenameFromDisposition(null, "fallback.codex")).toBe("fallback.codex")
    expect(filenameFromDisposition("attachment", "fallback.codex")).toBe("fallback.codex")
  })
})
