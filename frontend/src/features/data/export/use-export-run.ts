"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { downloadExport, saveBlob, type ExportRequest, type TransferProgress } from "@/lib/api/transfer"
import { isAbort } from "@/lib/upload"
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

  // Leaving the page cancels the run, and nothing a cancelled or superseded run still has in flight may touch state or disk.
  useEffect(
    () => () => {
      controller.current?.abort()
      controller.current = null
    },
    [],
  )

  const start = useCallback(async (request: ExportRequest, books: number) => {
    controller.current?.abort()
    const abort = new AbortController()
    controller.current = abort
    const live = () => controller.current === abort
    setRun({ status: "running", progress: null })
    try {
      const file = await downloadExport(request, { signal: abort.signal, onProgress: (progress) => live() && setRun({ status: "running", progress }) })
      const manifest = await readManifest(file.blob)
      // Last look before anything is written: a cancel, a newer run or leaving the page means no file.
      if (abort.signal.aborted) throw new DOMException("The export was cancelled.", "AbortError")
      saveBlob(file)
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
      if (live()) setRun(isAbort(error) ? { status: "cancelled" } : { status: "error", message: messageOf(error) })
    }
  }, [])

  const cancel = useCallback(() => controller.current?.abort(), [])
  const reset = useCallback(() => setRun({ status: "idle" }), [])
  return { run, start, cancel, reset }
}
