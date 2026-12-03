/**
 * The binary download the JSON client cannot do: the streamed `.codex` export with progress.
 * (Multipart uploads, with progress, live in `lib/upload.ts`.)
 */
import { apiBase } from "./client"
import { localDateStamp } from "../time"
import { errorFromBody, ApiError } from "./errors"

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
  return { blob, filename: filenameFromDisposition(res.headers.get("content-disposition"), `codex-export-${localDateStamp()}.codex`) }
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
