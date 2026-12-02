"use client"

import { useMemo, useRef, type PointerEvent } from "react"
import { tiltFor } from "./grid-layout"

const VARS = ["--rx", "--ry", "--mx", "--my"] as const

function reduceMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

function clear(el: HTMLElement) {
  for (const v of VARS) el.style.removeProperty(v)
  delete el.dataset.tracking
  delete el.dataset.opening
}

/**
 * Pointer-tracked 3D tilt and glare for a poster. Writes CSS custom properties straight to the
 * element (one rAF per frame), so hovering never re-renders React. Touch and reduced motion get
 * no tracking: the CSS `data-active` state provides a fixed pose instead.
 */
export function usePosterPointer() {
  const frameRef = useRef(0)
  return useMemo(() => {
    const frame = frameRef
    return {
      onPointerMove(e: PointerEvent<HTMLElement>) {
        if (e.pointerType === "touch" || reduceMotion()) return
        const el = e.currentTarget
        const { clientX, clientY } = e
        cancelAnimationFrame(frame.current)
        frame.current = requestAnimationFrame(() => {
          const rect = el.querySelector(".cx-front")?.getBoundingClientRect()
          if (!rect) return
          const t = tiltFor(clientX - rect.left, clientY - rect.top, rect.width, rect.height)
          el.dataset.tracking = "true"
          el.style.setProperty("--rx", `${t.rx.toFixed(2)}deg`)
          el.style.setProperty("--ry", `${t.ry.toFixed(2)}deg`)
          el.style.setProperty("--mx", `${t.mx}%`)
          el.style.setProperty("--my", `${t.my}%`)
        })
      },
      onPointerLeave(e: PointerEvent<HTMLElement>) {
        cancelAnimationFrame(frame.current)
        clear(e.currentTarget)
      },
      /** Flatten the card before the preview morphs from it, so the shared cover starts undistorted. */
      settle(el: HTMLElement) {
        cancelAnimationFrame(frame.current)
        clear(el)
        el.dataset.opening = "true"
      },
    }
  }, [])
}
