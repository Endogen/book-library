"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback } from "react"

/** A tab (or section) that lives in the URL: `/settings?tab=providers`. Other params are preserved. */
export function useUrlTab<T extends string>(parse: (raw: string | null) => T, param = "tab") {
  const params = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  const tab = parse(params.get(param))
  const setTab = useCallback(
    (next: T) => {
      const search = new URLSearchParams(params.toString())
      search.set(param, next)
      router.replace(`${pathname}?${search.toString()}`, { scroll: false })
    },
    [params, param, pathname, router],
  )
  return [tab, setTab] as const
}
