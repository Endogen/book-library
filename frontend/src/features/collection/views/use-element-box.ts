"use client"

import { useCallback, useEffect, useState } from "react"

interface Box {
  width: number
  top: number
}

const read = (el: HTMLElement): Box => ({ width: Math.round(el.clientWidth), top: Math.round(el.getBoundingClientRect().top + window.scrollY) })
const same = (a: Box | null, b: Box) => a !== null && a.width === b.width && Math.abs(a.top - b.top) < 2

/**
 * Width and page offset of the element a virtualised view lives in. `box` is null until measured so
 * the server never renders a layout for the wrong viewport (phones would flash a desktop layout).
 * `ref` is a callback ref: a view that first renders a skeleton (no data yet) attaches the element later, and is measured then.
 */
export function useElementBox() {
  const [el, setEl] = useState<HTMLDivElement | null>(null)
  const [box, setBox] = useState<Box | null>(null)

  const ref = useCallback((node: HTMLDivElement | null) => {
    setEl(node)
    setBox(node ? read(node) : null)
  }, [])

  useEffect(() => {
    if (!el) return
    const measure = () => {
      // Read once, outside the updater: React may re-run an updater against an older state, and one that
      // allocated a fresh box each time would hand every such render a new identity.
      const next = read(el)
      setBox((cur) => (same(cur, next) ? cur : next))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    // Content inserted above the element (a banner, a wrapped toolbar) moves it without resizing it.
    observer.observe(document.body)
    window.addEventListener("resize", measure)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [el])

  return { ref, box }
}
