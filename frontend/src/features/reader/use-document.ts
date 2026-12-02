"use client"

import { useEffect, useState } from "react"
import type { BookFileMeta } from "@/lib/api/schemas"
import { UnsupportedFormatError, openSource } from "./sources/open"
import type { DocumentSource } from "./sources/types"

export type DocState =
  | { status: "loading" }
  | { status: "ready"; source: DocumentSource }
  | { status: "unsupported"; message: string }
  | { status: "error"; message: string }

type Keyed = { fileId: string; state: DocState }

/** Loads (and disposes) the document of one file. Switching files shows "loading" without any state reset in an effect. */
export function useDocument({ id, kind }: Pick<BookFileMeta, "id" | "kind">): DocState {
  const [keyed, setKeyed] = useState<Keyed | null>(null)
  useEffect(() => {
    let cancelled = false
    let opened: DocumentSource | null = null
    openSource({ id, kind })
      .then((source) => {
        if (cancelled) return source.dispose()
        opened = source
        setKeyed({ fileId: id, state: { status: "ready", source } })
      })
      .catch((e: unknown) => {
        if (cancelled) return
        const message = e instanceof Error ? e.message : "This file could not be opened."
        setKeyed({ fileId: id, state: e instanceof UnsupportedFormatError ? { status: "unsupported", message } : { status: "error", message } })
      })
    return () => {
      cancelled = true
      opened?.dispose()
    }
  }, [id, kind])
  return keyed?.fileId === id ? keyed.state : { status: "loading" }
}
