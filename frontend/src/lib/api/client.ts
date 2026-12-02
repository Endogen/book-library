import type { z } from "zod"
import { ApiError, errorFromBody } from "./errors"

export type QueryScalar = string | number | boolean
export type QueryValue = QueryScalar | readonly QueryScalar[] | null | undefined
export type QueryParams = Record<string, QueryValue>

/** Base URL: same-origin in the browser, direct to the backend during SSR. */
export function apiBase(): string {
  if (typeof window !== "undefined") return "/api/v1"
  const backend = process.env.BOOKLIB_BACKEND_URL ?? "http://127.0.0.1:8000"
  return `${backend.replace(/\/$/, "")}/api/v1`
}

function isPresent(value: QueryScalar): boolean {
  return value !== ""
}

/** Serialises params; arrays repeat the key (`tag=a&tag=b`); empty values are dropped. */
export function buildQuery(params: QueryParams): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined) continue
    const values = Array.isArray(value) ? value : [value]
    for (const v of values) if (isPresent(v)) search.append(key, String(v))
  }
  return search.toString()
}

export interface RequestOptions<T> {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  query?: QueryParams
  body?: unknown
  schema?: z.ZodType<T>
  signal?: AbortSignal
  headers?: Record<string, string>
  /** Forwarded to fetch (e.g. Next's `cache`/`next` options on the server). */
  init?: RequestInit
}

function encodeBody(body: unknown, headers: Headers): BodyInit | undefined {
  if (body === undefined) return undefined
  if (body instanceof FormData || body instanceof Blob || typeof body === "string") return body
  headers.set("content-type", "application/json")
  return JSON.stringify(body)
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text()
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause
    throw new ApiError(0, "network_error", "Could not reach the server. Check your connection and try again.")
  }
}

function validate<T>(status: number, data: unknown, schema?: z.ZodType<T>): T {
  if (!schema) return data as T
  const parsed = schema.safeParse(data)
  if (parsed.success) return parsed.data
  throw new ApiError(status, "invalid_response", "The server returned data in an unexpected shape.", {
    issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
  })
}

export async function request<T = unknown>(path: string, opts: RequestOptions<T> = {}): Promise<T> {
  const headers = new Headers({ accept: "application/json", ...opts.headers })
  const qs = opts.query ? buildQuery(opts.query) : ""
  const url = `${apiBase()}${path}${qs ? `?${qs}` : ""}`
  const res = await send(url, {
    ...opts.init,
    method: opts.method ?? "GET",
    credentials: "include",
    signal: opts.signal,
    headers,
    body: encodeBody(opts.body, headers),
  })
  const data = await readJson(res)
  if (!res.ok) throw errorFromBody(res.status, data)
  return validate(res.status, data, opts.schema)
}

type Verb = Omit<RequestOptions<never>, "method" | "body" | "schema">
type Typed<T> = Verb & { schema?: z.ZodType<T> }

export const api = {
  get: <T = unknown>(path: string, opts: Typed<T> = {}) => request<T>(path, { ...opts, method: "GET" }),
  post: <T = unknown>(path: string, body?: unknown, opts: Typed<T> = {}) => request<T>(path, { ...opts, method: "POST", body }),
  put: <T = unknown>(path: string, body?: unknown, opts: Typed<T> = {}) => request<T>(path, { ...opts, method: "PUT", body }),
  patch: <T = unknown>(path: string, body?: unknown, opts: Typed<T> = {}) => request<T>(path, { ...opts, method: "PATCH", body }),
  delete: <T = unknown>(path: string, opts: Typed<T> = {}) => request<T>(path, { ...opts, method: "DELETE" }),
}
