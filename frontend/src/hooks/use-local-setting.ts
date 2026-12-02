import { useCallback, useSyncExternalStore } from "react"

const EVENT = "codex:local-setting"
/** Session-only copy so the control still works when storage is unavailable. */
const memory = new Map<string, string>()

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null
  } catch {
    return memory.get(key) ?? null
  }
}

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener)
  window.addEventListener(EVENT, listener)
  return () => {
    window.removeEventListener("storage", listener)
    window.removeEventListener(EVENT, listener)
  }
}

/**
 * A remembered per-browser choice (a grouping mode, a density). Server and first client
 * render use `fallback`; the stored value takes over right after hydration. Unknown stored
 * values are ignored, storage failures (private mode) degrade to in-session defaults.
 */
export function useLocalSetting<T extends string>(key: string, fallback: T, allowed: readonly T[]): [T, (value: T) => void] {
  const stored = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null,
  )
  const value = allowed.includes(stored as T) ? (stored as T) : fallback
  const set = useCallback(
    (next: T) => {
      memory.set(key, next)
      try {
        window.localStorage.setItem(key, next)
      } catch {
        /* nicety, not a requirement */
      }
      window.dispatchEvent(new Event(EVENT))
    },
    [key],
  )
  return [value, set]
}
