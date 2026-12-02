"use client"

import { useEffect, useRef } from "react"
import type { ViewMode } from "./view"

/** Marks the element a view renders into, so the restorer can tell when the new view has mounted. */
export const VIEW_ATTR = "data-collection-view"

const MAX_FRAMES = 60

/**
 * Scrolls to `target` once the page is tall enough to reach it (a virtualised view only gets its full
 * height after it has measured itself), giving up after about a second and landing as near as it can.
 */
function scrollWhenReachable(target: number, view: ViewMode, cancelled: () => boolean, frame = 0) {
  if (cancelled()) return
  const mounted = document.querySelector(`[${VIEW_ATTR}="${view}"]`)
  const reachable = document.documentElement.scrollHeight - window.innerHeight >= target
  if ((mounted && reachable) || frame >= MAX_FRAMES) {
    if (mounted || target === 0) window.scrollTo(0, target)
    return
  }
  requestAnimationFrame(() => scrollWhenReachable(target, view, cancelled, frame + 1))
}

/**
 * Each view remembers where you were in it: switching to another view and back lands you at the same
 * place, and a view you have not visited starts at the top. The first render leaves the scroll alone.
 */
export function useViewScroll(view: ViewMode) {
  const saved = useRef(new Map<ViewMode, number>())
  const first = useRef(true)
  useEffect(() => {
    let cancelled = false
    if (first.current) first.current = false
    else scrollWhenReachable(saved.current.get(view) ?? 0, view, () => cancelled)
    const memory = saved.current
    return () => {
      cancelled = true
      memory.set(view, window.scrollY)
    }
  }, [view])
}
