"use client"

import { useEffect } from "react"

/**
 * `<html data-hydrated>` means "every part of the page is live": the app's own root and each Suspense boundary of the
 * layout. A boundary hydrates later than the root, so a flag set by the root alone lets a click (or a test) land on
 * markup that has no handlers yet, and a modal opened then marks a header inert that React has not attached to.
 */
const PARTS = ["root", "topbar", "bottomnav"] as const
type Part = (typeof PARTS)[number]

const hydrated = new Set<Part>()

/** For tests: forget which parts have hydrated. */
export function resetHydrationMarks(): void {
  hydrated.clear()
}

/** Render once inside the part it stands for (next to the boundary's content); its effect runs when that part is live. */
export function HydrationMark({ part }: { part: Part }) {
  useEffect(() => {
    hydrated.add(part)
    if (PARTS.every((p) => hydrated.has(p))) document.documentElement.dataset.hydrated = "true"
  }, [part])
  return null
}
