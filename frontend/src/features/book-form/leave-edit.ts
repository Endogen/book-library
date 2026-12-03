"use client"

import { useRouter } from "next/navigation"
import { useCallback } from "react"
import { withBase } from "@/lib/base-path"

/** Soft links to /books/[id] are intercepted into the preview modal (over the edit form), so those go out by a real navigation. */
const needsHardNavigation = (target: string) => target.startsWith("/books/")

/** The browser's previous page is on this site: the Edit link that brought us here was a normal link. */
const cameFromThisSite = () => {
  try {
    return document.referrer !== "" && new URL(document.referrer).origin === window.location.origin && window.history.length > 1
  } catch {
    return false
  }
}

/**
 * How the edit page is left. `from` is where the edit was opened (a popup over a list, the detail page, ...).
 * Cancel steps back in history, so the previous page returns exactly as it was; Save goes to the same place
 * (soft where it can, so the "Saved" toast survives). Without an origin both go to the book page.
 */
export function useLeaveEdit(from: string | null, bookId: string) {
  const router = useRouter()
  const target = from ?? `/books/${bookId}`
  const go = useCallback(() => (needsHardNavigation(target) ? window.location.replace(withBase(target)) : router.replace(target)), [target, router])
  const cancel = useCallback(() => (from && cameFromThisSite() ? window.history.back() : window.location.replace(withBase(target))), [from, target])
  return { target, cancel, done: go }
}
