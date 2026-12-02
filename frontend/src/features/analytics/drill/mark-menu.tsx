"use client"

import { Filter, ListOrdered, Microscope, ArrowUpRight } from "lucide-react"
import Link from "next/link"
import { useEffect, useRef } from "react"
import { createPortal } from "react-dom"
import type { WidgetMarkEvent } from "../widgets/host"
import { collectionHrefFor } from "./drill-sheet"

export interface MarkMenuState {
  event: WidgetMarkEvent
  /** Whether a cross-filter on this mark is already active. */
  selected: boolean
}

interface MarkMenuProps {
  state: MarkMenuState | null
  onClose: () => void
  onFilter: (event: WidgetMarkEvent) => void
  onList: (event: WidgetMarkEvent) => void
  exploreHref: (event: WidgetMarkEvent) => string | null
}

const ITEM = "flex min-h-9 w-full items-center gap-2 px-2.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none touch:min-h-11"

/** Context menu for a chart mark (right-click, Shift-click, long-press tap on touch, Shift+F10 on the keyboard). */
export function MarkMenu({ state, onClose, onFilter, onList, exploreHref }: MarkMenuProps) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!state) return
    ref.current?.querySelector<HTMLElement>("button, a")?.focus()
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return
      if (e instanceof PointerEvent && ref.current?.contains(e.target as Node)) return
      onClose()
    }
    document.addEventListener("keydown", close)
    document.addEventListener("pointerdown", close)
    window.addEventListener("scroll", onClose, { passive: true, once: true })
    return () => {
      document.removeEventListener("keydown", close)
      document.removeEventListener("pointerdown", close)
      window.removeEventListener("scroll", onClose)
    }
  }, [state, onClose])
  if (!state || typeof document === "undefined") return null
  const { event, selected } = state
  const collection = collectionHrefFor(event.scope).href
  const explore = exploreHref(event)
  const left = Math.min(event.x, window.innerWidth - 232)
  const top = Math.min(event.y, window.innerHeight - 190)
  return createPortal(
    <div ref={ref} role="menu" aria-label={event.target.label} style={{ left: Math.max(8, left), top: Math.max(8, top) }} className="fixed z-[60] w-56 border border-rule-strong bg-popover py-1 text-popover-foreground shadow-float">
      <p className="truncate border-b border-border px-2.5 pb-1.5 font-display text-sm font-medium" title={event.target.label}>
        {event.target.label}
      </p>
      <button type="button" role="menuitem" className={ITEM} onClick={() => { onFilter(event); onClose() }}>
        <Filter className="size-4" aria-hidden="true" /> {selected ? "Remove dashboard filter" : "Filter dashboard to this"}
      </button>
      <button type="button" role="menuitem" className={ITEM} onClick={() => { onList(event); onClose() }}>
        <ListOrdered className="size-4" aria-hidden="true" /> List the books
      </button>
      {collection && (
        <Link role="menuitem" href={collection} className={ITEM} onClick={onClose}>
          <ArrowUpRight className="size-4" aria-hidden="true" /> Open in collection
        </Link>
      )}
      {explore && (
        <Link role="menuitem" href={explore} className={ITEM} onClick={onClose}>
          <Microscope className="size-4" aria-hidden="true" /> Explore this
        </Link>
      )}
    </div>,
    document.body,
  )
}
