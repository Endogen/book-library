"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type MouseEvent, type PointerEvent } from "react"
import type { BookSummary } from "@/lib/api/schemas"
import type { SelectionApi } from "../../selection"
import { activateBook } from "../shared"
import type { ShelfBookHandlers } from "./ShelfBook"
import type { ShelfItem } from "./pack"

/** How long the pointer may stray off a book (onto a neighbour's gap) before it slides back in. */
const LEAVE_DELAY_MS = 90

interface Active {
  id: string
  /** Pulled out by a finger: the peek card shows "tap again". */
  touch: boolean
}

/**
 * Which book is pulled out, and how every input reaches that decision:
 * hover (mouse/pen), keyboard focus (mirrors hover), touch (tap pulls out and peeks, a second tap opens).
 */
export function useShelfInteraction(onOpen: (book: BookSummary) => void, selection: SelectionApi) {
  const [active, setActive] = useState<Active | null>(null)
  const pointer = useRef<string>("mouse")
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activeRef = useRef(active)
  useEffect(() => {
    activeRef.current = active
  })
  useEffect(() => () => void (leaveTimer.current && clearTimeout(leaveTimer.current)), [])

  const clearLeave = () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current)
    leaveTimer.current = null
  }

  const handlers = useMemo<ShelfBookHandlers>(
    () => ({
      onPointerEnter: (id: string, e: PointerEvent) => {
        if (e.pointerType === "touch") return
        clearLeave()
        setActive({ id, touch: false })
      },
      onPointerLeave: (id: string) => {
        clearLeave()
        leaveTimer.current = setTimeout(() => setActive((cur) => (cur?.id === id && !cur.touch ? null : cur)), LEAVE_DELAY_MS)
      },
      onFocus: (id: string, e: FocusEvent) => {
        if (e.currentTarget.matches(":focus-visible")) setActive({ id, touch: false })
      },
      onBlur: (id: string) => setActive((cur) => (cur?.id === id && !cur.touch ? null : cur)),
      onClick: (item: ShelfItem, e: MouseEvent) => {
        const book = item.book
        const touched = pointer.current === "touch"
        const modifier = e.shiftKey || e.metaKey || e.ctrlKey
        if (touched && !selection.active && !modifier && activeRef.current?.id !== book.id) {
          setActive({ id: book.id, touch: true })
          return
        }
        activateBook(book, e, selection, onOpen)
      },
    }),
    [onOpen, selection],
  )

  /** Records what kind of pointer is acting; attach to the cabinet in the capture phase. */
  const trackPointer = useCallback((e: PointerEvent) => {
    pointer.current = e.pointerType
    // a finger touching anywhere but a book puts the pulled-out one back
    if (e.pointerType === "touch" && !(e.target as Element).closest("[data-shelf-book]")) setActive(null)
  }, [])

  // The wider page too: a tap outside the cabinet dismisses a peek.
  useEffect(() => {
    if (!active?.touch) return
    const dismiss = (e: globalThis.PointerEvent) => {
      if (!(e.target as Element).closest("[data-shelf-book]")) setActive(null)
    }
    document.addEventListener("pointerdown", dismiss)
    return () => document.removeEventListener("pointerdown", dismiss)
  }, [active?.touch])

  return { active, handlers, trackPointer }
}
