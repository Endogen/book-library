"use client"

import { useRouter } from "next/navigation"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"

function internalHref(anchor: HTMLAnchorElement): string | null {
  if (anchor.target && anchor.target !== "_self") return null
  if (anchor.hasAttribute("download")) return null
  const url = new URL(anchor.href, window.location.href)
  if (url.origin !== window.location.origin) return null
  const here = new URL(window.location.href)
  if (url.pathname === here.pathname && url.search === here.search) return null
  return url.pathname + url.search + url.hash
}

const isPlainClick = (event: MouseEvent): boolean => event.button === 0 && !event.defaultPrevented && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)

function clickedHref(event: MouseEvent): string | null {
  const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null
  return anchor ? internalHref(anchor) : null
}

/** Marks the extra history entry the guard pushes, so it is only ever popped while it is still the current one. */
const GUARD_KEY = "__codexUnsavedGuard"

/** One extra entry with the same URL, so the back button lands on it and can be intercepted. */
function pushGuardEntry() {
  window.history.pushState({ ...window.history.state, [GUARD_KEY]: true }, "", window.location.href)
}

/** Removes the guard entry again, but only while it is on top: anything pushed since must not be undone. */
function popGuardEntry() {
  const state: unknown = window.history.state
  if (state && typeof state === "object" && GUARD_KEY in state) window.history.back()
}

/** Wires the three ways of leaving a page (tab close, in-app link, back button) to `ask` while `guarded.current`. */
function installGuard(guarded: { current: boolean }, ask: (href: string | null) => void): () => void {
  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (!guarded.current) return
    event.preventDefault()
    event.returnValue = ""
  }
  const onClick = (event: MouseEvent) => {
    if (!guarded.current || !isPlainClick(event)) return
    const href = clickedHref(event)
    if (!href) return
    event.preventDefault()
    event.stopPropagation()
    ask(href)
  }
  const onPopState = () => {
    if (!guarded.current) return
    // Undo the back step, then ask.
    pushGuardEntry()
    ask(null)
  }
  window.addEventListener("beforeunload", onBeforeUnload)
  document.addEventListener("click", onClick, true)
  window.addEventListener("popstate", onPopState)
  return () => {
    window.removeEventListener("beforeunload", onBeforeUnload)
    document.removeEventListener("click", onClick, true)
    window.removeEventListener("popstate", onPopState)
  }
}

/**
 * Warns before the owner loses unsaved work: tab close/reload (beforeunload), in-app links (captured clicks) and the
 * browser back button. Returns the confirmation dialog to render and `release()` to call right before an intentional
 * navigation after a successful save.
 */
export function useUnsavedGuard(dirty: boolean): { dialog: ReactNode; release: () => void } {
  const router = useRouter()
  const [pending, setPending] = useState<{ href: string | null } | null>(null)
  const guarded = useRef(dirty)
  const pushed = useRef(false)
  const released = useRef(false)

  useEffect(() => {
    guarded.current = dirty
  }, [dirty])

  useEffect(() => {
    if (!dirty) return
    if (!pushed.current) {
      pushGuardEntry()
      pushed.current = true
    }
    return installGuard(guarded, (href) => setPending({ href }))
  }, [dirty])

  // Clean again (a typed character deleted): drop the guard entry, or Cancel/Back would first step onto it and seem
  // to do nothing. Not after release(): the save has already started its own navigation, which replaces the entry.
  useEffect(() => {
    if (dirty || !pushed.current || released.current) return
    pushed.current = false
    popGuardEntry()
  }, [dirty])

  const release = useCallback(() => {
    guarded.current = false
    released.current = true
  }, [])

  const leave = () => {
    const target = pending
    guarded.current = false
    setPending(null)
    if (target?.href) router.push(target.href)
    else window.history.go(-2)
  }

  const dialog = (
    <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="font-display">Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>You have changes that are not saved yet, or a file that is still uploading. They will be lost if you leave this page.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep editing</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={leave}>
            Leave page
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
  return { dialog, release }
}
