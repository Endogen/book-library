import { createMockApi, type MockApi } from "../../fixtures/mock-api"
import { readUpload } from "../../fixtures/transfer"
import { withBase, BASE_PATH } from "@/lib/base-path"
import { DEMO_PASSWORD } from "./config"
import { demoBooks, NEW_BOOK_SLOTS, NEW_DASHBOARD_SLOTS, newBookIds, newDashboardIds } from "./dataset"
import { createReplayLog, isWrite, type LoggedCall } from "./replay-log"

/** What the service worker sends for each `/api/v1/*` request, and what it expects back (see demo/sw.js). */
interface RelayedRequest {
  type: "codex-demo-request"
  method: string
  pathname: string
  search: string
  body: string
  contentType?: string
  /** Raw bytes of a multipart upload (imports), null otherwise. */
  upload?: ArrayBuffer | null
}

interface RelayedResponse {
  status: number
  headers: Record<string, string>
  body: ArrayBuffer | null
}

const SAMPLES = ["sample.txt", "sample.md", "sample.pdf", "sample.epub"]

/** The four tiny sample documents every digital copy serves, fetched once so the (synchronous) mock can hand them out. */
async function loadSamples(): Promise<Map<string, Uint8Array>> {
  const entries = await Promise.all(
    SAMPLES.map(async (name) => {
      const res = await fetch(withBase(`/demo-files/${name}`))
      return [name, new Uint8Array(await res.arrayBuffer())] as const
    }),
  )
  return new Map(entries)
}

class PoolExhausted extends Error {}

type IdKind = "book" | "dashboard" | "wish" | "reading" | "loan" | "quote"

/** Hands out the pre-rendered ids in order. */
function idPool() {
  const pools = { book: newBookIds(), dashboard: newDashboardIds() }
  const counters = { wish: 0, reading: 0, loan: 0, quote: 0 }
  return (kind: IdKind): string => {
    // Wishes and a book's records have no page of their own, so they need no pre-rendered id: a counter keeps replays deterministic.
    if (kind in counters) return `${kind}-${++counters[kind as keyof typeof counters]}`
    const id = pools[kind as keyof typeof pools].shift()
    if (!id) throw new PoolExhausted(kind)
    return id
  }
}

const EXHAUSTED = {
  book: `The demo has room for ${NEW_BOOK_SLOTS} new books. Reload the page to start over.`,
  dashboard: `The demo has room for ${NEW_DASHBOARD_SLOTS} new dashboards. Reload the page to start over.`,
}

function encode(res: ReturnType<MockApi["handle"]>): RelayedResponse {
  const headers = { ...res.headers }
  if (res.json !== undefined) {
    headers["content-type"] = "application/json"
    return { status: res.status, headers, body: new TextEncoder().encode(JSON.stringify(res.json)).buffer as ArrayBuffer }
  }
  return { status: res.status, headers, body: res.body ? (res.body.slice().buffer as ArrayBuffer) : null }
}

/**
 * Serves the mock API from this tab. State lives in memory and is rebuilt after every page load by replaying what the
 * visitor did in this tab (see replay-log.ts); nothing a visitor does leaves the browser. The service worker only
 * relays requests here.
 */
export async function startMockHost(): Promise<void> {
  const samples = await loadSamples()
  const nextId = idPool()
  const session = { authed: false }
  const log = createReplayLog(sessionStorage)
  const api = createMockApi({
    password: DEMO_PASSWORD,
    books: demoBooks(),
    readSample: (name) => samples.get(name) ?? new Uint8Array(),
    newId: nextId,
  })

  const run = (call: LoggedCall) => api.handle({ method: call.method, pathname: call.pathname.slice(BASE_PATH.length), search: new URLSearchParams(call.search), body: call.body, session })
  for (const call of log.calls()) run(call)

  const answer = async (request: RelayedRequest): Promise<RelayedResponse> => {
    let body: unknown = null
    try {
      body = request.upload ? await readUpload(request.contentType, request.upload) : request.body ? JSON.parse(request.body) : null
    } catch {
      body = null
    }
    const call = { method: request.method, pathname: request.pathname, search: request.search, body }
    try {
      const res = run(call)
      if (isWrite(call.method) && res.status < 400) log.record(call)
      if (res.delayMs) await new Promise((resolve) => setTimeout(resolve, res.delayMs))
      return encode(res)
    } catch (error) {
      if (!(error instanceof PoolExhausted)) throw error
      const kind = error.message as "book" | "dashboard"
      return encode({ status: 409, json: { error: { code: "demo_full", message: EXHAUSTED[kind] } } })
    }
  }

  navigator.serviceWorker.addEventListener("message", (event: MessageEvent<RelayedRequest>) => {
    const [port] = event.ports
    if (event.data?.type !== "codex-demo-request" || !port) return
    void answer(event.data).then((res) => port.postMessage(res, res.body ? [res.body] : []))
  })
}
