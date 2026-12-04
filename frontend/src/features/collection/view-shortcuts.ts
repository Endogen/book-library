"use client"

import { useEffect } from "react"
import { isTypingTarget } from "@/lib/typing-target"
import { VIEWS, type ViewMode } from "./view"

type KeyLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">

/** The shortcut key shown on each view's tooltip: its position in the switcher. */
export const VIEW_KEYS: Record<ViewMode, string> = Object.fromEntries(VIEWS.map((v, i) => [v, String(i + 1)])) as Record<ViewMode, string>

/** Which view a key press selects. Bare digits only: with a modifier it belongs to the browser. */
export function viewForKey(e: KeyLike): ViewMode | null {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return null
  return VIEWS.find((v) => VIEW_KEYS[v] === e.key) ?? null
}

/** Any modal surface: base-ui alert dialogs (the bulk-delete confirm) use role="alertdialog", not "dialog". */
export const OPEN_DIALOG = "[role=dialog], [role=alertdialog]"

/** Keys 1, 2 and 3 pick list, shelf and library, unless typing or a dialog is open. Call once, from the page. */
export function useViewShortcuts(setView: (view: ViewMode) => void) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const view = viewForKey(e)
      if (!view || e.defaultPrevented || e.repeat || isTypingTarget(e.target) || document.querySelector(OPEN_DIALOG)) return
      setView(view)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [setView])
}
