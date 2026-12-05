"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { isApiError } from "@/lib/api/errors"
import type { WishItem } from "@/lib/api/schemas"
import { useRemoveWishNow } from "@/lib/api/wishlist-hooks"

/** How long "Undo" is offered (the toast pauses while the pointer is on it, and so does the removal). */
const UNDO_MS = 6000

/**
 * Removing a wish waits while it can be undone. The row is hidden at once; the DELETE goes out when the toast times out
 * or is dismissed, when the page is left, or when the tab closes. "Undo" only shows the row again. Nothing is created
 * again, so the wish keeps its id, its place in the list and its price check, and a wish for a book owned meanwhile
 * (which the server would refuse to add again) comes back too.
 */
export function useUndoableRemoval() {
  const removeNow = useRemoveWishNow()
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set())
  const pending = useRef(new Map<string, WishItem>())

  const show = useCallback((id: string) => {
    setHidden((ids) => {
      const next = new Set(ids)
      next.delete(id)
      return next
    })
  }, [])

  /** Sends the removal unless it was undone or sent already; the row stays hidden until the server answers. */
  const commit = useCallback(
    (id: string) => {
      const item = pending.current.get(id)
      if (!item) return
      pending.current.delete(id)
      removeNow(id).then(
        () => show(id),
        (error: unknown) => {
          show(id)
          toast.error(isApiError(error) ? error.message : `Could not remove “${item.title}”.`)
        },
      )
    },
    [removeNow, show],
  )

  const remove = useCallback(
    (item: WishItem) => {
      pending.current.set(item.id, item)
      setHidden((ids) => new Set(ids).add(item.id))
      const undo = () => {
        if (pending.current.delete(item.id)) show(item.id)
      }
      toast(`Removed “${item.title}”`, {
        duration: UNDO_MS,
        action: { label: "Undo", onClick: undo },
        onAutoClose: () => commit(item.id),
        onDismiss: () => commit(item.id),
      })
    },
    [commit, show],
  )

  useEffect(() => {
    const waiting = pending.current
    const flush = () => [...waiting.keys()].forEach(commit)
    window.addEventListener("pagehide", flush)
    return () => {
      window.removeEventListener("pagehide", flush)
      flush()
    }
  }, [commit])

  return { hidden, remove }
}
