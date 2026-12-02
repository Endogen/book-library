"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback, useMemo, useState } from "react"
import { History } from "../model/history"
import { parseExplorer, serializeExplorer, type ExplorerState } from "../model/explorer-state"

export interface ExplorerController {
  state: ExplorerState
  /** Applies a change; `coalesce` merges rapid edits of one control (typing a limit) into a single undo step. */
  change: (next: ExplorerState | ((s: ExplorerState) => ExplorerState), coalesce?: string) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
}

/** The explorer's state lives in the URL (shareable, back-button safe) with an in-memory undo stack beside it. */
export function useExplorer(): ExplorerController {
  const params = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  const key = params.toString()
  const state = useMemo(() => parseExplorer(new URLSearchParams(key)), [key])
  const [history, setHistory] = useState(() => History.init(state))
  const write = useCallback(
    (next: ExplorerState) => {
      const qs = serializeExplorer(next).toString()
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
    },
    [pathname, router],
  )

  const change = useCallback(
    (next: ExplorerState | ((s: ExplorerState) => ExplorerState), coalesce?: string) => {
      const value = typeof next === "function" ? next(state) : next
      setHistory((h) => h.push(value, coalesce ?? null))
      write(value)
    },
    [state, write],
  )
  const move = useCallback(
    (direction: "undo" | "redo") => {
      const next = direction === "undo" ? history.undo() : history.redo()
      setHistory(next)
      write(next.present)
    },
    [history, write],
  )
  return { state, change, undo: () => move("undo"), redo: () => move("redo"), canUndo: history.canUndo, canRedo: history.canRedo }
}
