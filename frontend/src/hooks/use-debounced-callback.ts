import { useCallback, useEffect, useRef } from "react"

/** Returns a stable function that calls `fn` once `delay` ms after the last invocation. */
export function useDebouncedCallback<Args extends unknown[]>(fn: (...args: Args) => void, delay: number) {
  const fnRef = useRef(fn)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    fnRef.current = fn
  })
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
  return useCallback(
    (...args: Args) => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => fnRef.current(...args), delay)
    },
    [delay],
  )
}

/** Debounced copy of a value. */
export { useDebouncedValue } from "./use-debounced-value"
