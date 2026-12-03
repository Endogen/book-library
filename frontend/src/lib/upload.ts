import type { z } from "zod"
import { ApiError, errorFromBody, parseJsonBody } from "./api/errors"
import { formatBytes } from "./format"
import { withBase } from "@/lib/base-path"

/** `BOOKLIB_MAX_UPLOAD_MB` defaults to 200 on the server; a 413 teaches us the real number. */
export const DEFAULT_MAX_UPLOAD_BYTES = 200 * 1024 * 1024

let knownLimit = DEFAULT_MAX_UPLOAD_BYTES

export const uploadLimit = () => knownLimit

/** Remembers a limit reported by the server (413 details, or settings if they ever carry it). */
export function rememberUploadLimit(bytes: number): void {
  if (Number.isFinite(bytes) && bytes > 0) knownLimit = bytes
}

export interface UploadProgress {
  loaded: number
  total: number
  /** 0..1, or null when the browser cannot tell. */
  fraction: number | null
}

export interface UploadOptions<T> {
  /** Path below /api/v1, e.g. `/images`. */
  path: string
  file: Blob
  filename?: string
  /** Multipart field name, `file` by default. */
  field?: string
  /** Extra form fields. */
  fields?: Record<string, string>
  schema?: z.ZodType<T>
  onProgress?: (progress: UploadProgress) => void
  signal?: AbortSignal
  /** Extra attempts after a network error or 502/503/504. Default 2. */
  retries?: number
  /** Overrides the pre-check limit. */
  maxBytes?: number
  /** Test seam. */
  createXhr?: () => XMLHttpRequest
  /** Test seam: backoff in ms for attempt n (1-based). */
  backoff?: (attempt: number) => number
}

/** Returns an error message when `file` is over the limit, otherwise null. */
export function sizeProblem(file: Blob, maxBytes = knownLimit): string | null {
  return file.size > maxBytes ? `This file is ${formatBytes(file.size)}; the limit is ${formatBytes(maxBytes)}.` : null
}

const RETRYABLE = new Set([0, 502, 503, 504])

function attemptOnce<T>(opts: UploadOptions<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    // An XHR that was never sent cannot be aborted (no `abort` event fires), so a signal that is already
    // cancelled must reject here or the promise would hang forever.
    if (opts.signal?.aborted) return reject(new DOMException("Upload cancelled", "AbortError"))
    const xhr = (opts.createXhr ?? (() => new XMLHttpRequest()))()
    const form = new FormData()
    for (const [key, value] of Object.entries(opts.fields ?? {})) form.set(key, value)
    form.set(opts.field ?? "file", opts.file, opts.filename ?? (opts.file instanceof File ? opts.file.name : "upload"))
    xhr.open("POST", withBase(`/api/v1${opts.path}`))
    xhr.withCredentials = true
    xhr.setRequestHeader("accept", "application/json")
    xhr.upload.onprogress = (e) =>
      opts.onProgress?.({ loaded: e.loaded, total: e.total, fraction: e.lengthComputable && e.total > 0 ? e.loaded / e.total : null })
    xhr.onerror = () => reject(new ApiError(0, "network_error", "Could not reach the server. Check your connection and try again."))
    xhr.ontimeout = xhr.onerror
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"))
    xhr.onload = () => {
      const body = parseJsonBody(xhr.responseText)
      if (xhr.status >= 200 && xhr.status < 300) {
        const parsed = opts.schema ? opts.schema.safeParse(body) : { success: true as const, data: body as T }
        if (parsed.success) resolve(parsed.data)
        else reject(new ApiError(xhr.status, "invalid_response", "The server returned data in an unexpected shape."))
        return
      }
      const error = errorFromBody(xhr.status, body)
      const max = Number((error.details as { max_bytes?: unknown } | undefined)?.max_bytes)
      if (xhr.status === 413) rememberUploadLimit(max)
      reject(error)
    }
    opts.signal?.addEventListener("abort", () => xhr.abort(), { once: true })
    xhr.send(form)
  })
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Upload cancelled", "AbortError"))
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener("abort", () => (clearTimeout(timer), reject(new DOMException("Upload cancelled", "AbortError"))), { once: true })
  })

/**
 * Multipart upload with progress, cancel (AbortSignal), retry of transient failures and a size pre-check.
 * Used for covers, photos and digital copies; XHR because `fetch` still cannot report upload progress.
 */
export async function uploadFile<T = unknown>(opts: UploadOptions<T>): Promise<T> {
  const tooBig = sizeProblem(opts.file, opts.maxBytes)
  if (tooBig) throw new ApiError(413, "payload_too_large", tooBig)
  const retries = opts.retries ?? 2
  const backoff = opts.backoff ?? ((n: number) => 400 * n)
  for (let attempt = 0; ; attempt++) {
    try {
      return await attemptOnce(opts)
    } catch (error) {
      const retryable = error instanceof ApiError && RETRYABLE.has(error.status)
      if (!retryable || attempt >= retries) throw error
      await sleep(backoff(attempt + 1), opts.signal)
    }
  }
}

export const isAbort = (error: unknown): boolean => error instanceof DOMException && error.name === "AbortError"
