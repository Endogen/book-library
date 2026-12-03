"use client"

import { useCallback, useSyncExternalStore } from "react"
import { LENGTH_UNITS, defaultLengthUnit, type LengthUnit } from "@/lib/dimensions"

export const LENGTH_UNIT_KEY = "codex.length-unit"
const CHANGED = "codex:length-unit"

/** The choice of this page load, used only while storage is blocked (private mode) so the switch still works. */
let session: LengthUnit | null = null

function read(): LengthUnit {
  try {
    const stored = window.localStorage.getItem(LENGTH_UNIT_KEY)
    const unit = LENGTH_UNITS.find((u) => u === stored)
    if (unit) return unit
  } catch {
    if (session) return session
  }
  return defaultLengthUnit(window.navigator.language)
}

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener)
  window.addEventListener(CHANGED, listener)
  return () => {
    window.removeEventListener("storage", listener)
    window.removeEventListener(CHANGED, listener)
  }
}

/**
 * The unit (cm or inches) this browser shows book sizes in. A per-device preference: remembered in localStorage, defaulting
 * to the locale's habit; every component using it follows a change at once. Centimetres during SSR.
 */
export function useLengthUnit(): readonly [LengthUnit, (unit: LengthUnit) => void] {
  const unit = useSyncExternalStore(subscribe, read, () => "cm" as const)
  const set = useCallback((next: LengthUnit) => {
    session = next
    try {
      window.localStorage.setItem(LENGTH_UNIT_KEY, next)
    } catch {
      // not remembered across visits, but `session` and the event below still update this page
    }
    window.dispatchEvent(new Event(CHANGED))
  }, [])
  return [unit, set] as const
}
