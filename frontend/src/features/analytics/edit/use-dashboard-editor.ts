"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useState } from "react"
import { dashboardsApi } from "@/lib/api/analytics"
import { qk } from "@/lib/api/keys"
import { toDashboardInput, type Dashboard } from "@/lib/api/schemas/analytics"
import { sameContent } from "../model/dashboard-edit"
import { prune } from "../model/filter-model"
import { History } from "../model/history"
import { Saver, type SaveStatus } from "../model/saver"

export interface DashboardEditor {
  active: boolean
  /** What to render: the draft while editing, the server's copy otherwise. */
  dashboard: Dashboard
  status: SaveStatus
  canUndo: boolean
  canRedo: boolean
  enter: () => void
  /** Saves anything pending, then leaves edit mode; stays in edit mode (status `error`) and resolves `false` when the save failed. */
  exit: () => Promise<boolean>
  /** Applies an edit; edits sharing a `coalesce` key (typing a title) undo as one step. */
  edit: (update: (d: Dashboard) => Dashboard, coalesce?: string) => void
  undo: () => void
  redo: () => void
  retry: () => void
}

/**
 * Owner edit mode of one dashboard: a draft with undo/redo, autosaved (debounced PUT) and mirrored into the TanStack
 * cache on success. While editing the page renders the draft, so a background refetch cannot clobber unsaved work.
 */
export function useDashboardEditor(server: Dashboard): DashboardEditor {
  const qc = useQueryClient()
  const [history, setHistory] = useState<History<Dashboard> | null>(null)
  const [status, setStatus] = useState<SaveStatus>("idle")
  const [saver] = useState(
    () =>
      new Saver<Dashboard>(async (draft, options) => {
        const input = toDashboardInput({ ...draft, name: draft.name.trim() || "Untitled dashboard", global_filter: prune(draft.global_filter) })
        const saved = await dashboardsApi.update(draft.id, input, options)
        qc.setQueryData<Dashboard[]>(qk.dashboards.all, (list) => list?.map((d) => (d.id === saved.id ? saved : d)))
        qc.setQueryData(qk.dashboards.detail(saved.id), saved)
      }, setStatus),
  )

  // Leaving the dashboard (unmount) or the page with unsaved work: save it now instead of dropping the debounced edit.
  useEffect(() => {
    const onHide = () => void saver.flush({ keepalive: true })
    window.addEventListener("pagehide", onHide)
    return () => {
      window.removeEventListener("pagehide", onHide)
      void saver.flush()
    }
  }, [saver])

  const push = useCallback(
    (next: History<Dashboard>) => {
      setHistory(next)
      saver.schedule(next.present)
    },
    [saver],
  )

  const enter = useCallback(() => setHistory(History.init(server)), [server])
  const exit = useCallback(async () => {
    if (!(await saver.flush())) return false
    setHistory(null)
    setStatus("idle")
    return true
  }, [saver])

  const edit = useCallback(
    (update: (d: Dashboard) => Dashboard, coalesce?: string) => {
      if (!history) return
      const next = update(history.present)
      if (sameContent(next, history.present)) return
      push(history.push(next, coalesce ?? null))
    },
    [history, push],
  )
  const undo = useCallback(() => history?.canUndo && push(history.undo()), [history, push])
  const redo = useCallback(() => history?.canRedo && push(history.redo()), [history, push])
  const retry = useCallback(() => void saver.flush(), [saver])

  return { active: history !== null, dashboard: history?.present ?? server, status, canUndo: history?.canUndo ?? false, canRedo: history?.canRedo ?? false, enter, exit, edit, undo, redo, retry }
}
