"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useRef, useState } from "react"
import { toast } from "sonner"
import { qk } from "@/lib/api/keys"
import { isAbort, uploadFile } from "@/lib/upload"

export interface UploadItem {
  key: string
  name: string
  size: number
  /** 0..1, null while the browser cannot tell. */
  fraction: number | null
  status: "uploading" | "done" | "error"
  error?: string
}

/** Uploads digital copies one after another, with progress, cancel and a refresh of the book when each one lands. */
export function useFileUploads(bookId: string) {
  const qc = useQueryClient()
  const [items, setItems] = useState<UploadItem[]>([])
  const aborts = useRef(new Map<string, AbortController>())
  const patch = useCallback((key: string, change: Partial<UploadItem>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...change } : i))), [])

  const add = useCallback(
    async (files: readonly File[]) => {
      const queued: UploadItem[] = files.map((f, i) => ({ key: `${Date.now()}-${i}-${f.name}`, name: f.name, size: f.size, fraction: 0, status: "uploading" }))
      setItems((list) => [...list.filter((i) => i.status === "uploading"), ...queued])
      for (const [i, file] of files.entries()) {
        const { key } = queued[i]
        const controller = new AbortController()
        aborts.current.set(key, controller)
        try {
          await uploadFile({ path: `/books/${encodeURIComponent(bookId)}/files`, file, signal: controller.signal, onProgress: (p) => patch(key, { fraction: p.fraction }) })
          patch(key, { status: "done", fraction: 1 })
          // the whole books prefix: list rows and the "has a digital copy" filter carry `has_file` too
          await qc.invalidateQueries({ queryKey: qk.books.all })
          toast.success("Digital copy added", { description: file.name })
        } catch (error) {
          if (isAbort(error)) setItems((list) => list.filter((it) => it.key !== key))
          else patch(key, { status: "error", error: error instanceof Error ? error.message : "Upload failed." })
        } finally {
          aborts.current.delete(key)
        }
      }
    },
    [bookId, patch, qc],
  )

  const cancel = useCallback((key: string) => aborts.current.get(key)?.abort(), [])
  const dismiss = useCallback((key: string) => setItems((list) => list.filter((i) => i.key !== key)), [])
  return { items, add, cancel, dismiss }
}
