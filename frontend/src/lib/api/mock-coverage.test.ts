/**
 * Drift guard: every endpoint the UI calls must be answered by the shared mock API (demo, `npm run mock`, e2e), not by
 * its "No mock for ..." 404. Each fetcher in `resources.ts` and `transfer.ts` is called with stand-in arguments while
 * the HTTP layer only records method and path; a new fetcher is covered without touching this file.
 */
import { describe, expect, it, vi } from "vitest"
import { createMockApi } from "../../../fixtures/mock-api"

interface Call {
  method: string
  path: string
  query: string
  body: unknown
}

const calls: Call[] = []

vi.mock("./client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./client")>()
  const record = (method: string, path: string, body: unknown, opts?: { query?: Parameters<typeof actual.buildQuery>[0] }) => {
    calls.push({ method, path, query: opts?.query ? actual.buildQuery(opts.query) : "", body })
    return Promise.resolve(undefined)
  }
  return {
    ...actual,
    apiBase: () => "/api/v1",
    api: {
      get: (path: string, opts?: { query?: never }) => record("GET", path, null, opts),
      post: (path: string, body?: unknown, opts?: { query?: never }) => record("POST", path, body ?? null, opts),
      put: (path: string, body?: unknown, opts?: { query?: never }) => record("PUT", path, body ?? null, opts),
      patch: (path: string, body?: unknown, opts?: { query?: never }) => record("PATCH", path, body ?? null, opts),
      delete: (path: string, opts?: { query?: never }) => record("DELETE", path, null, opts),
    },
  }
})

vi.mock("../upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../upload")>()),
  postForm: (req: { path: string }) => (calls.push({ method: "POST", path: req.path, query: "", body: null }), Promise.resolve(undefined)),
}))

const resources = await import("./resources")
const { downloadExport } = await import("./transfer")

/** Real book ids as arguments: ids land in the path, and every other parameter tolerates a string. */
const standIns = (count: number) => Array.from({ length: Math.max(count, 3) }, (_, i) => (i === 0 ? "b01" : "b02"))

describe("the mock API answers every endpoint the UI calls", () => {
  it("covers each fetcher of resources.ts", async () => {
    const fetchers = Object.entries(resources).flatMap(([group, value]) =>
      value && typeof value === "object" ? Object.entries(value as Record<string, unknown>).filter(([, fn]) => typeof fn === "function").map(([name, fn]) => [`${group}.${name}`, fn as (...args: unknown[]) => unknown] as const) : [],
    )
    expect(fetchers.length).toBeGreaterThan(20)
    for (const [name, fn] of fetchers) {
      const before = calls.length
      await fn(...standIns(fn.length))
      expect(calls.length, `${name} made no request`).toBe(before + 1)
    }
  })

  it("covers the export download and the CSV template link", async () => {
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      calls.push({ method: init.method ?? "GET", path: url.replace(/^\/api\/v1/, ""), query: "", body: JSON.parse(String(init.body ?? "null")) })
      return Promise.resolve(new Response(new Uint8Array(1)))
    })
    await downloadExport({ include_files: true, include_images: true })
    calls.push({ method: "GET", path: "/import/csv/template", query: "", body: null })
  })

  it("has a route for all of them", () => {
    const api = createMockApi({ readSample: () => new Uint8Array([1]) })
    const unmocked = calls
      .map((call) => ({ call, res: api.handle({ method: call.method, pathname: `/api/v1${call.path}`, search: new URLSearchParams(call.query), body: call.body, session: { authed: true } }) }))
      .filter(({ res }) => res.status === 404 && /^No mock for/.test((res.json as { error?: { message?: string } } | undefined)?.error?.message ?? ""))
      .map(({ call }) => `${call.method} ${call.path}`)
    expect(calls.length).toBeGreaterThan(20)
    expect(unmocked).toEqual([])
  })
})
