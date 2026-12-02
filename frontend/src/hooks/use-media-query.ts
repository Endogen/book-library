"use client"

import { useSyncExternalStore } from "react"

/** Live `matchMedia` result. `serverValue` is only used for server HTML and hydration. */
export function useMediaQuery(query: string, serverValue = false): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mql = window.matchMedia(query)
      mql.addEventListener("change", notify)
      return () => mql.removeEventListener("change", notify)
    },
    () => window.matchMedia(query).matches,
    () => serverValue,
  )
}
