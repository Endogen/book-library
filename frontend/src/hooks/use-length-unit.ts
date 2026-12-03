"use client"

import { useCallback, useSyncExternalStore } from "react"
import { LENGTH_UNITS, defaultLengthUnit, type LengthUnit } from "@/lib/dimensions"

export const LENGTH_UNIT_KEY = "codex.length-unit"
const CHANGED = "codex:length-unit"

function read(): LengthUnit {
  try {
    const stored = window.localStorage.getItem(LENGTH_UNIT_KEY)
    const unit = LENGTH_UNITS.find((u) => u === stored)
    if (unit) return unit
  } catch {
    // storage blocked: fall through to the locale's habit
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
    try {
      window.localStorage.setItem(LENGTH_UNIT_KEY, next)
    } catch {
      // not remembered, but the event below still updates this page
    }
    window.dispatchEvent(new Event(CHANGED))
  }, [])
  return [unit, set] as const
}
