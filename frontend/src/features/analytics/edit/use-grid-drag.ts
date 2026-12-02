"use client"

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import type { Widget } from "@/lib/api/schemas/analytics"
import { moveWidget, resizeWidget } from "../model/dashboard-edit"
import { COLS, snapDelta } from "../model/grid-layout"

export type DragKind = "move" | "resize"

export interface DragView {
  id: string
  kind: DragKind
  /** Raw pointer movement, for the lifted widget to follow the finger. */
  dx: number
  dy: number
}

interface Session {
  id: string
  kind: DragKind
  startX: number
  startY: number
  base: Widget[]
  grid: HTMLElement
}

const px = (el: HTMLElement, name: string, fallback: number) => Number.parseFloat(getComputedStyle(el).getPropertyValue(name)) || fallback

const sameLayouts = (a: Widget[], b: Widget[]) => a.every((w, i) => w.layout.x === b[i].layout.x && w.layout.y === b[i].layout.y && w.layout.w === b[i].layout.w && w.layout.h === b[i].layout.h)

/** The widgets as they would be after dragging by (dx, dy) pixels. */
function preview(s: Session, dx: number, dy: number): Widget[] {
  const row = px(s.grid, "--row", 56)
  const gap = px(s.grid, "--gap", 16)
  const col = (s.grid.getBoundingClientRect().width - gap * (COLS - 1)) / COLS
  const target = s.base.find((w) => w.id === s.id)
  if (!target) return s.base
  const dc = snapDelta(dx, col, gap)
  const dr = snapDelta(dy, row, gap)
  return s.kind === "move" ? moveWidget(s.base, s.id, target.layout.x + dc, target.layout.y + dr) : resizeWidget(s.base, s.id, target.layout.w + dc, target.layout.h + dr)
}

/**
 * Pointer drag and resize on the 12-column grid. Uses document-level listeners (not pointer capture) so the dragged DOM
 * node can stay put while the others reflow; `touch-action: none` on the handles keeps touch drags from scrolling.
 * Escape cancels; releasing commits the previewed layout through `onCommit`.
 */
export function useGridDrag(widgets: Widget[], onCommit: (next: Widget[]) => void) {
  const [live, setLive] = useState<{ view: DragView; widgets: Widget[] } | null>(null)
  const session = useRef<Session | null>(null)
  const commit = useRef(onCommit)
  useEffect(() => {
    commit.current = onCommit
  })
  const cleanup = useRef<(() => void) | null>(null)
  useEffect(() => () => cleanup.current?.(), [])

  const begin = useCallback(
    (e: ReactPointerEvent<HTMLElement>, id: string, kind: DragKind) => {
      const grid = e.currentTarget.closest<HTMLElement>(".a-grid")
      if (!grid || (e.pointerType === "mouse" && e.button !== 0)) return
      e.preventDefault()
      const s: Session = { id, kind, startX: e.clientX, startY: e.clientY, base: widgets, grid }
      session.current = s
      let last = widgets
      const move = (ev: PointerEvent) => {
        const dx = ev.clientX - s.startX
        const dy = ev.clientY - s.startY
        const next = preview(s, dx, dy)
        if (!sameLayouts(next, last)) last = next
        setLive({ view: { id, kind, dx, dy }, widgets: last })
      }
      const stop = (apply: boolean) => {
        cleanup.current?.()
        session.current = null
        setLive(null)
        if (apply && !sameLayouts(last, s.base)) commit.current(last)
      }
      const up = () => stop(true)
      const key = (ev: KeyboardEvent) => ev.key === "Escape" && stop(false)
      const cancel = () => stop(false)
      cleanup.current = () => {
        window.removeEventListener("pointermove", move)
        window.removeEventListener("pointerup", up)
        window.removeEventListener("pointercancel", cancel)
        window.removeEventListener("keydown", key)
        cleanup.current = null
      }
      window.addEventListener("pointermove", move)
      window.addEventListener("pointerup", up)
      window.addEventListener("pointercancel", cancel)
      window.addEventListener("keydown", key)
      setLive({ view: { id, kind, dx: 0, dy: 0 }, widgets })
    },
    [widgets],
  )

  return { begin, dragging: live?.view ?? null, preview: live?.widgets ?? widgets }
}
