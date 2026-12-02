"use client"

import { useCallback, useEffect, useState } from "react"
import { EmptyState } from "@/components/codex/EmptyState"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useBook } from "@/lib/api/hooks"
import { PreviewBody } from "./preview-body"
import { useNeighbors } from "./use-neighbors"
import { usePreviewNav } from "./use-preview-nav"

export { PreviewModal } from "./preview-chrome"

function PreviewSkeleton() {
  return (
    <div className="grid sm:grid-cols-[15.5rem_1fr]" aria-busy="true" aria-label="Loading book">
      <div className="grid place-items-center bg-sunken px-8 py-8">
        <Skeleton className="aspect-[2/3] w-32 sm:w-full" />
      </div>
      <div className="space-y-3 p-5 sm:p-7">
        <Skeleton className="h-9 w-3/4" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    </div>
  )
}

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.getAttribute("role") === "slider")

/** Left and right arrows step through neighbours unless the user is typing or a confirmation is open. */
function useArrowKeys(onStep: (to: "next" | "previous") => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || typing(e.target) || document.querySelector("[role=alertdialog]")) return
      if (e.key === "ArrowRight") onStep("next")
      else if (e.key === "ArrowLeft") onStep("previous")
    }
    // Capture phase: the dialog's own key handling would otherwise swallow the arrows first.
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [onStep])
}

/** Content of the preview: the book, its neighbours in the current list, and every action. */
export function BookPreview({ bookId }: { bookId: string }) {
  const { data, isPending, isError, error, refetch } = useBook(bookId)
  const neighbors = useNeighbors(bookId)
  const nav = usePreviewNav()
  const [direction, setDirection] = useState<1 | -1>(1)
  const step = useCallback(
    (to: "next" | "previous") => {
      const id = neighbors[to]
      if (!id) return
      setDirection(to === "next" ? 1 : -1)
      nav.goTo(id)
    },
    [neighbors, nav],
  )
  useArrowKeys(step)
  if (isPending) return <PreviewSkeleton />
  if (isError || !data)
    return (
      <div className="p-6">
        <EmptyState role="alert" title="Could not open this book" description={error?.message} action={<Button onClick={() => refetch()}>Try again</Button>} />
      </div>
    )
  return <PreviewBody book={data} neighbors={neighbors} direction={direction} onStep={step} onDeleted={nav.close} />
}
