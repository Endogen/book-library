"use client"

import { useEffect, useRef } from "react"

/**
 * `<html data-hydrated>` means "every part of the page is live". Each Suspense boundary hydrates on its own, after the
 * root, so the flag cannot come from one place: a click (or a test) acting on it early lands on server HTML with no
 * handlers, and a modal opened then marks that HTML inert behind React's back (a hydration mismatch).
 *
 * So every part carries a mark: the root, and the content and fallback of every boundary (`@/components/suspense`
 * adds them). A mark is an element in the server HTML, so a part that has not hydrated yet is visible in the document;
 * its effect records it as live once React has attached to it. The flag is set when no mark in the document is still
 * waiting. A boundary still streaming shows its fallback, whose mark React does not hydrate while it waits, so a page
 * is never reported live while content is on its way.
 */
const live = new WeakSet<Element>()

export function HydrationMark() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (ref.current) live.add(ref.current)
    const marks = document.querySelectorAll("[data-hydration-mark]")
    if (Array.prototype.every.call(marks, (mark: Element) => live.has(mark))) document.documentElement.dataset.hydrated = "true"
  }, [])
  return <span ref={ref} hidden data-hydration-mark="" />
}
