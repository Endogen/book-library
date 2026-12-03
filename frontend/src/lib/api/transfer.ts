/**
 * Binary transfers the JSON client cannot do: streamed downloads with progress (`.codex` export)
 * and multipart uploads with progress (`.codex` / CSV import, via XHR because `fetch` has no upload events).
 */
import type { z } from "zod"
import { apiBase } from "./client"
import { ApiError, errorFromBody, parseJsonBody } from "./errors"

export interface TransferProgress {
  loaded: number
  /** Null when the size is unknown (no Content-Length). */
  total: number | null
}

const abortError = () => new DOMException("The transfer was cancelled.", "AbortError")
const networkError = () => new ApiError(0, "network_error", "Could not reach the server. Check your connection and try again.")

/** Reads a response body chunk by chunk, reporting progress; resolves with the assembled Blob. */
export async function readBodyWithProgress(
  res: Response,
  onProgress?: (progress: TransferProgress) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  if (!res.body) return res.blob()
  const length = Number(res.headers.get("content-length"))
  const total = Number.isFinite(length) && length > 0 ? length : null
  const reader = res.body.getReader()
  const parts: Uint8Array<ArrayBuffer>[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value as Uint8Array<ArrayBuffer>)
    loaded += value.byteLength
    onProgress?.({ loaded, total })
    if (signal?.aborted) {
      await reader.cancel()
      throw abortError()
    }
  }
  return new Blob(parts, { type: res.headers.get("content-type") ?? "application/octet-stream" })
}

/** `filename*=UTF-8''...` wins over `filename="..."`; falls back when neither is present. */
export function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback
  const encoded = /filename\*=(?:UTF-8|utf-8)''([^;]+)/.exec(header)?.[1]
  if (encoded) {
    try {
      return decodeURIComponent(encoded.trim())
    } catch {
      /* fall through to the plain form */
    }
  }
  return /filename="?([^";]+)"?/.exec(header)?.[1]?.trim() ?? fallback
}

export interface ExportRequest {
  /** Omitted = the whole collection (which also carries settings). */
  ids?: string[]
  include_files: boolean
  include_images: boolean
}

export interface ExportedFile {
  blob: Blob
  filename: string
}

const today = () => new Date().toISOString().slice(0, 10)

/** `POST /export`, streamed so the UI can show progress for large archives. */
export async function downloadExport(
  request: ExportRequest,
  opts: { onProgress?: (progress: TransferProgress) => void; signal?: AbortSignal } = {},
): Promise<ExportedFile> {
  let res: Response
  try {
    res = await fetch(`${apiBase()}/export`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", accept: "application/zip" },
      body: JSON.stringify(request),
      signal: opts.signal,
    })
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") throw cause
    throw networkError()
  }
  if (!res.ok) throw errorFromBody(res.status, await res.json().catch(() => undefined))
  const blob = await readBodyWithProgress(res, opts.onProgress, opts.signal)
  return { blob, filename: filenameFromDisposition(res.headers.get("content-disposition"), `codex-export-${today()}.codex`) }
}

/** Hands a Blob to the browser's download manager. */
export function saveBlob(file: ExportedFile): void {
  const url = URL.createObjectURL(file.blob)
  const link = Object.assign(document.createElement("a"), { href: url, download: file.filename })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export type UploadPhase = "uploading" | "processing"
export interface UploadProgress {
  phase: UploadPhase
  loaded: number
  total: number
}

/**
 * Multipart POST with upload progress. `phase` flips to "processing" once every byte is sent and the server
 * is still working (dry runs and imports can take a while on big archives).
 */
export function uploadForm<T>(
  path: string,
  form: FormData,
  opts: { schema: z.ZodType<T>; onProgress?: (progress: UploadProgress) => void; signal?: AbortSignal },
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    // `abort` never fires for an already-cancelled signal: do not start the upload at all.
    if (opts.signal?.aborted) return reject(abortError())
    const xhr = new XMLHttpRequest()
    xhr.open("POST", `${apiBase()}${path}`)
    xhr.withCredentials = true
    xhr.setRequestHeader("accept", "application/json")
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) opts.onProgress?.({ phase: e.loaded >= e.total ? "processing" : "uploading", loaded: e.loaded, total: e.total })
    }
    xhr.onerror = () => reject(networkError())
    xhr.onabort = () => reject(abortError())
    xhr.onload = () => {
      const data = parseJsonBody(xhr.responseText)
      if (xhr.status < 200 || xhr.status >= 300) return reject(errorFromBody(xhr.status, data))
      const parsed = opts.schema.safeParse(data)
      if (parsed.success) return resolve(parsed.data)
      reject(new ApiError(xhr.status, "invalid_response", "The server returned data in an unexpected shape."))
    }
    opts.signal?.addEventListener("abort", () => xhr.abort(), { once: true })
    xhr.send(form)
  })
}
