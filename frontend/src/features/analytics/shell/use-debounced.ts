"use client"

import { useCallback, useEffect, useRef } from "react"

/** Calls `fn` with the latest arguments after `delay` ms of quiet; flushes nothing on unmount (the URL write is idempotent). */
export function useDebouncedCallback<A extends unknown[]>(fn: (...args: A) => void, delay = 300): (...args: A) => void {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const latest = useRef(fn)
  useEffect(() => {
    latest.current = fn
  })
  useEffect(() => () => clearTimeout(timer.current), [])
  return useCallback(
    (...args: A) => {
      clearTimeout(timer.current)
      timer.current = setTimeout(() => latest.current(...args), delay)
    },
    [delay],
  )
}
