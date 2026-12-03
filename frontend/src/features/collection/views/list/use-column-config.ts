"use client"

import { useCallback, useMemo, useState, useSyncExternalStore } from "react"
import { useAuth, useSettings, useUpdateSettings } from "@/lib/api"
import { columnsFor } from "@/lib/book-columns"
import { STORAGE_KEY, parseStored, reduceConfig, resolveColumns, serialise, type ColumnAction, type ColumnConfig } from "./column-config"

const EVENT = "codex:list-config"
/** In-session copy for when storage is unavailable (private mode). */
let memory: string | null = null

function read(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? memory
  } catch {
    return memory
  }
}

function write(value: string) {
  memory = value
  try {
    window.localStorage.setItem(STORAGE_KEY, value)
  } catch {
    /* kept in memory for this session */
  }
  window.dispatchEvent(new Event(EVENT))
}

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener)
  window.addEventListener(EVENT, listener)
  return () => {
    window.removeEventListener("storage", listener)
    window.removeEventListener(EVENT, listener)
  }
}

/**
 * The table configuration. Widths and density are per device (localStorage). The column list is also
 * the owner's setting (`ui.columns`): signed in it is written through to the server and wins on read,
 * so it follows them between devices; anonymous visitors only ever have their own device's choice.
 */
export function useColumnConfig(): { config: ColumnConfig; dispatch: (action: ColumnAction) => void } {
  const { authenticated } = useAuth()
  const settings = useSettings()
  const { mutate } = useUpdateSettings()
  const raw = useSyncExternalStore(subscribe, read, () => null)
  const stored = useMemo(() => parseStored(raw), [raw])
  // The server list the owner just chose, until the PUT settles (otherwise the old list flashes back).
  const [pending, setPending] = useState<string[] | null>(null)

  const serverColumns = pending ?? settings.data?.ui.columns
  const columns = useMemo(() => columnsFor(authenticated, resolveColumns({ authenticated, local: stored?.columns ?? null, server: serverColumns })), [authenticated, stored, serverColumns])
  const config = useMemo<ColumnConfig>(() => ({ columns, widths: stored?.widths ?? {}, density: stored?.density ?? "comfortable" }), [columns, stored])

  const dispatch = useCallback(
    (action: ColumnAction) => {
      const next = reduceConfig(config, action)
      if (next === config) return
      write(serialise(next))
      if (authenticated && next.columns.join() !== config.columns.join()) {
        setPending(next.columns)
        mutate({ ui: { columns: next.columns } }, { onSettled: () => setPending(null) })
      }
    },
    [authenticated, config, mutate],
  )
  return { config, dispatch }
}
