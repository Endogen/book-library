"use client"

import { useMemo, useSyncExternalStore } from "react"
import { LAST_EXPORT_EVENT, parseLastExport, readLastExportRaw, type LastExport } from "./export-estimate"

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener)
  window.addEventListener(LAST_EXPORT_EVENT, listener)
  return () => {
    window.removeEventListener("storage", listener)
    window.removeEventListener(LAST_EXPORT_EVENT, listener)
  }
}

/** The most recent export made from this browser (null on the server and until one exists). */
export function useLastExport(): LastExport | null {
  const raw = useSyncExternalStore(subscribe, readLastExportRaw, () => null)
  return useMemo(() => parseLastExport(raw), [raw])
}
