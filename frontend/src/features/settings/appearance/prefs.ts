import { z } from "zod"

/** Per-device display preferences (theme itself belongs to next-themes). Stored in localStorage, applied as `<html data-*>`. */
export const MOTION_CHOICES = ["system", "reduce", "full"] as const
export const DENSITY_CHOICES = ["comfortable", "compact"] as const

const prefsSchema = z.object({
  motion: z.enum(MOTION_CHOICES).catch("system"),
  density: z.enum(DENSITY_CHOICES).catch("comfortable"),
})
export type Prefs = z.infer<typeof prefsSchema>
export const DEFAULT_PREFS: Prefs = { motion: "system", density: "comfortable" }
export const PREFS_KEY = "codex.prefs"

export function parsePrefs(raw: string | null): Prefs {
  if (!raw) return DEFAULT_PREFS
  try {
    return prefsSchema.parse(JSON.parse(raw))
  } catch {
    return DEFAULT_PREFS
  }
}

export function applyPrefs(prefs: Prefs, root: HTMLElement = document.documentElement): void {
  root.dataset.motion = prefs.motion
  root.dataset.density = prefs.density
}

/** The `reducedMotion` mode for motion's `<MotionConfig>`. */
export function motionConfig(motion: Prefs["motion"]): "user" | "always" | "never" {
  return motion === "reduce" ? "always" : motion === "full" ? "never" : "user"
}

/* A tiny external store so every consumer (settings screen, MotionConfig, the root applier) agrees. */
const listeners = new Set<() => void>()
let cache: { raw: string | null; prefs: Prefs } | null = null
/** Set when the browser refused the write (private mode, full quota): the choice still holds for this page view. */
let unsaved: Prefs | null = null

function read(): Prefs {
  if (unsaved) return unsaved
  let raw: string | null = null
  try {
    raw = window.localStorage.getItem(PREFS_KEY)
  } catch {
    /* private mode: defaults */
  }
  if (cache && cache.raw === raw) return cache.prefs
  cache = { raw, prefs: parsePrefs(raw) }
  return cache.prefs
}

export const getPrefs = read
export const getServerPrefs = () => DEFAULT_PREFS

export function setPrefs(patch: Partial<Prefs>): void {
  const next = { ...read(), ...patch }
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(next))
    unsaved = null
  } catch {
    unsaved = next
  }
  applyPrefs(next)
  listeners.forEach((l) => l())
}

export function subscribePrefs(listener: () => void): () => void {
  listeners.add(listener)
  window.addEventListener("storage", listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", listener)
  }
}
