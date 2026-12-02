"use client"

import { MotionConfig } from "motion/react"
import { useEffect, useSyncExternalStore, type ReactNode } from "react"
import { applyPrefs, getPrefs, getServerPrefs, motionConfig, subscribePrefs } from "./prefs"

export function usePrefs() {
  return useSyncExternalStore(subscribePrefs, getPrefs, getServerPrefs)
}

/** Applies the per-device display preferences app-wide: `<html data-motion data-density>` and motion's reduced-motion mode. */
export function AppearanceRoot({ children }: { children: ReactNode }) {
  const prefs = usePrefs()
  useEffect(() => applyPrefs(prefs), [prefs])
  return <MotionConfig reducedMotion={motionConfig(prefs.motion)}>{children}</MotionConfig>
}
