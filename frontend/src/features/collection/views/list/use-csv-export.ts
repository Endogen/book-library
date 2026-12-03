"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useRef, useState } from "react"
import type { ExportRun } from "@/features/data"
import type { BookSummary } from "@/lib/api/schemas"
import { isAbort } from "@/lib/upload"
import { exportVisibleColumns } from "./export-csv"

/** A CSV run has no result card: the browser saves the file, so `done` is simply idle again. */
export type CsvRun = Exclude<ExportRun, { status: "done" }>

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "The CSV export failed.")

/** Runs the visible-columns export with progress (books fetched so far), one run at a time, cancelled on unmount. */
export function useCsvExport() {
  const client = useQueryClient()
  const [run, setRun] = useState<CsvRun>({ status: "idle" })
  const controller = useRef<AbortController | null>(null)

  useEffect(
    () => () => {
      controller.current?.abort()
      controller.current = null
    },
    [],
  )

  const start = useCallback(
    async (books: readonly BookSummary[], columns: readonly string[], locale: string) => {
      if (controller.current) return
      const abort = new AbortController()
      controller.current = abort
      setRun({ status: "running", progress: { loaded: 0, total: books.length } })
      try {
        await exportVisibleColumns(books, columns, locale, client, {
          signal: abort.signal,
          onProgress: (loaded, total) => controller.current === abort && setRun({ status: "running", progress: { loaded, total } }),
        })
        if (controller.current === abort) setRun({ status: "idle" })
      } catch (error) {
        if (controller.current === abort) setRun(isAbort(error) ? { status: "cancelled" } : { status: "error", message: messageOf(error) })
      } finally {
        if (controller.current === abort) controller.current = null
      }
    },
    [client],
  )

  const cancel = useCallback(() => controller.current?.abort(), [])
  return { run, start, cancel }
}
