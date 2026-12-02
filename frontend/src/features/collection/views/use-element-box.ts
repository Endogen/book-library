"use client"

import { useCallback, useLayoutEffect, useRef, useState } from "react"

/**
 * Width and page offset of the element a virtualised view lives in. `box` is null until measured so
 * the server never renders a layout for the wrong viewport (phones would flash a desktop layout).
 */
export function useElementBox() {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<{ width: number; top: number } | null>(null)

  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    const width = Math.round(el.clientWidth)
    const top = Math.round(el.getBoundingClientRect().top + window.scrollY)
    setBox((cur) => (cur && cur.width === width && Math.abs(cur.top - top) < 2 ? cur : { width, top }))
  }, [])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    // Content inserted above the element (a banner, a wrapped toolbar) moves it without resizing it.
    observer.observe(document.body)
    window.addEventListener("resize", measure)
    return () => {
      observer.disconnect()
      window.removeEventListener("resize", measure)
    }
  }, [measure])

  return { ref, box }
}
