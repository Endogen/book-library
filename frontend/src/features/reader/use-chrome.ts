"use client"

import { useCallback, useEffect, useRef, useState, type RefObject } from "react"
import { ownsArrowKeys } from "@/lib/typing-target"

/** Toolbar visibility: shown on activity, hidden after a pause, pinned while a panel is open. */
export function useAutoHide(pinned: boolean, delay = 3400) {
  const [visible, setVisible] = useState(true)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const arm = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setVisible(false), delay)
  }, [delay])
  const show = useCallback(() => {
    setVisible(true)
    arm()
  }, [arm])
  const toggle = useCallback(() => {
    setVisible((v) => {
      if (!v) arm()
      else if (timer.current) clearTimeout(timer.current)
      return !v
    })
  }, [arm])
  useEffect(() => {
    if (pinned) {
      if (timer.current) clearTimeout(timer.current)
      return
    }
    arm()
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [pinned, arm])
  return { visible: visible || pinned, show, toggle }
}

export function useFullscreen(target: RefObject<HTMLElement | null>) {
  const [active, setActive] = useState(false)
  useEffect(() => {
    const onChange = () => setActive(document.fullscreenElement !== null)
    document.addEventListener("fullscreenchange", onChange)
    return () => document.removeEventListener("fullscreenchange", onChange)
  }, [])
  const toggle = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void target.current?.requestFullscreen?.().catch(() => undefined)
  }, [target])
  return { active, toggle }
}

export interface ReaderKeyActions {
  next: () => void
  previous: () => void
  first: () => void
  last: () => void
  contents: () => void
  search: () => void
  bookmark: () => void
  fullscreen: () => void
  bigger: () => void
  smaller: () => void
  close: () => void
}

type KeyAction = keyof ReaderKeyActions

const KEYMAP: Record<string, KeyAction> = {
  ArrowRight: "next",
  PageDown: "next",
  ArrowLeft: "previous",
  PageUp: "previous",
  Home: "first",
  End: "last",
  t: "contents",
  T: "contents",
  "/": "search",
  b: "bookmark",
  B: "bookmark",
  f: "fullscreen",
  F: "fullscreen",
  "+": "bigger",
  "=": "bigger",
  "-": "smaller",
  Escape: "close",
}

export function actionForKey(e: Pick<KeyboardEvent, "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey">): KeyAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null
  if (e.key === " ") return e.shiftKey ? "previous" : "next"
  return KEYMAP[e.key] ?? null
}

/** Keyboard control of the reader. Ignored while typing and while a dialog (panel, popover) owns the keyboard. */
export function useReaderKeys(actions: ReaderKeyActions, enabled: boolean) {
  const ref = useRef(actions)
  useEffect(() => {
    ref.current = actions
  })
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      // Typing (comboboxes included), and inputs and sliders that move with the arrows, keep their keys.
      if (ownsArrowKeys(target)) return
      // Buttons and links use Space/Enter themselves; page turning with Space is for the page, not a focused control.
      if (e.key === " " && target && target.closest("button, a, [role=slider], [role=radio], summary")) return
      const action = actionForKey(e)
      if (!action) return
      e.preventDefault()
      ref.current[action]()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [enabled])
}
