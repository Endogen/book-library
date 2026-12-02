import { vi, type Mock } from "vitest"

type Json = unknown
export interface MockReply {
  status?: number
  json?: Json
  body?: BodyInit | null
  headers?: Record<string, string>
}
export type MockHandler = MockReply | ((req: MockRequest) => MockReply | Promise<MockReply>)

export interface MockRequest {
  url: URL
  method: string
  headers: Headers
  body: unknown
  init: RequestInit
}

interface Route {
  method: string
  pattern: string | RegExp
  handler: MockHandler
}

export interface FetchMock {
  /** The vi.fn installed as global fetch. */
  fn: Mock<typeof fetch>
  /** Register a route. `pattern` matches against pathname (+ search when it contains "?"). */
  on: (method: string, pattern: string | RegExp, handler: MockHandler) => FetchMock
  calls: () => MockRequest[]
  callsTo: (method: string, pattern: string | RegExp) => MockRequest[]
}

function matches(route: Route, method: string, url: URL): boolean {
  if (route.method !== "*" && route.method !== method) return false
  const target = typeof route.pattern === "string" && route.pattern.includes("?") ? url.pathname + url.search : url.pathname
  return typeof route.pattern === "string" ? target === route.pattern : route.pattern.test(target)
}

function parseBody(init: RequestInit): unknown {
  const raw = init.body
  if (typeof raw !== "string") return raw ?? null
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

function toRequest(input: RequestInfo | URL, init: RequestInit = {}): MockRequest {
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
  return {
    url: new URL(href, "http://localhost"),
    method: (init.method ?? "GET").toUpperCase(),
    headers: new Headers(init.headers),
    body: parseBody(init),
    init,
  }
}

function toResponse(reply: MockReply): Response {
  const status = reply.status ?? 200
  const empty = status === 204 || status === 205
  if (reply.json !== undefined && !empty) {
    return new Response(JSON.stringify(reply.json), {
      status,
      headers: { "content-type": "application/json", ...reply.headers },
    })
  }
  return new Response(empty ? null : (reply.body ?? null), { status, headers: reply.headers })
}

/**
 * MSW-free fetch mock. Install it with `const mock = installFetchMock()`;
 * unmatched requests fail loudly so tests never hit a real network.
 */
export function installFetchMock(): FetchMock {
  const routes: Route[] = []
  const seen: MockRequest[] = []
  const fn = vi.fn<typeof fetch>(async (input, init) => {
    const req = toRequest(input, init)
    seen.push(req)
    const route = routes.find((r) => matches(r, req.method, req.url))
    if (!route) throw new Error(`fetch-mock: no route for ${req.method} ${req.url.pathname}${req.url.search}`)
    const reply = typeof route.handler === "function" ? await route.handler(req) : route.handler
    return toResponse(reply)
  })
  vi.stubGlobal("fetch", fn)
  const mock: FetchMock = {
    fn,
    on(method, pattern, handler) {
      routes.push({ method: method.toUpperCase(), pattern, handler })
      return mock
    },
    calls: () => seen,
    callsTo: (method, pattern) => seen.filter((r) => matches({ method: method.toUpperCase(), pattern, handler: {} }, r.method, r.url)),
  }
  return mock
}
