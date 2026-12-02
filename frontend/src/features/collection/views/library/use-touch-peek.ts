"use client"

import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react"
import type { BookSummary } from "@/lib/api/schemas"
import type { SelectionApi } from "../../selection"
import { activateBook } from "../shared"

/**
 * Touch has no hover, so a poster needs a second state: the first tap "peeks" (tilt + info strip),
 * the second tap opens. Mouse and keyboard clicks open straight away. Selection mode always toggles.
 */
export function useTouchPeek(onOpen: (book: BookSummary) => void, selection: SelectionApi) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const pointer = useRef("mouse")
  const activeRef = useRef(activeId)
  useEffect(() => {
    activeRef.current = activeId
  })

  const onActivate = useCallback(
    (book: BookSummary, e: MouseEvent) => {
      const modifier = e.shiftKey || e.metaKey || e.ctrlKey
      if (pointer.current === "touch" && !selection.active && !modifier && activeRef.current !== book.id) {
        setActiveId(book.id)
        return
      }
      setActiveId(null)
      activateBook(book, e, selection, onOpen)
    },
    [onOpen, selection],
  )

  /** Capture-phase pointerdown on the view: remembers the pointer kind, and a touch elsewhere dismisses the peek. */
  const trackPointer = useCallback((e: PointerEvent) => {
    pointer.current = e.pointerType
    if (e.pointerType === "touch" && !(e.target as Element).closest("[data-poster]")) setActiveId(null)
  }, [])

  return { activeId, onActivate, trackPointer }
}
