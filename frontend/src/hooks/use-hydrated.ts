import { useSyncExternalStore } from "react"

const subscribe = () => () => undefined

/**
 * False during SSR and the hydrating render, true afterwards. Gate UI that depends on
 * client-only state (auth, localStorage) with it so server and first client render match.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false)
}
