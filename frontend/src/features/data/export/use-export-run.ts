"use client"

import { useCallback, useRef, useState } from "react"
import { downloadExport, saveBlob, type ExportRequest, type TransferProgress } from "@/lib/api/transfer"
import { readManifest, type Manifest } from "../archive/archive-info"
import { recordLastExport } from "./export-estimate"

export type ExportRun =
  | { status: "idle" }
  | { status: "running"; progress: TransferProgress | null }
  | { status: "done"; filename: string; bytes: number; manifest: Manifest | null }
  | { status: "error"; message: string }
  | { status: "cancelled" }

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "The export failed.")

/** Streams the archive with progress, saves it, then reads its manifest for the result summary. */
export function useExportRun() {
  const [run, setRun] = useState<ExportRun>({ status: "idle" })
  const controller = useRef<AbortController | null>(null)

  const start = useCallback(async (request: ExportRequest, books: number) => {
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    setRun({ status: "running", progress: null })
    try {
      const file = await downloadExport(request, { signal: abort.signal, onProgress: (progress) => setRun({ status: "running", progress }) })
      saveBlob(file)
      const manifest = await readManifest(file.blob)
      recordLastExport({
        at: new Date().toISOString(),
        bytes: file.blob.size,
        books: manifest?.counts.books ?? books,
        includeFiles: request.include_files,
        includeImages: request.include_images,
        scope: request.ids ? "selection" : "all",
      })
      setRun({ status: "done", filename: file.filename, bytes: file.blob.size, manifest })
    } catch (error) {
      const cancelled = error instanceof DOMException && error.name === "AbortError"
      setRun(cancelled ? { status: "cancelled" } : { status: "error", message: messageOf(error) })
    }
  }, [])

  const cancel = useCallback(() => controller.current?.abort(), [])
  const reset = useCallback(() => setRun({ status: "idle" }), [])
  return { run, start, cancel, reset }
}
