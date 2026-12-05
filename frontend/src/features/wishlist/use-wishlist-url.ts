"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useRef } from "react"
import { WISH_PRIORITIES, type WishPriority } from "@/lib/api/schemas"
import { SORTS, type WishSort } from "./model"

/** How a book is found in the add dialog: `?add=` opens it on that tab (the palette links straight to it). */
export const ADD_TABS = ["isbn", "search", "manual"] as const
export type AddTab = (typeof ADD_TABS)[number]

const pick = <T extends string>(options: readonly T[], value: string | null): T | null => (options.includes(value as T) ? (value as T) : null)

/** The wishlist's shareable state: `?priority=`, `?sort=`, `?add=`. Replaces history entries (filters are not pages). */
export function useWishlistUrl() {
  const params = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  // The query as last written: a navigation lands after the click, so two changes in a row (show all, then sort)
  // must build on each other, not on what the page rendered with.
  const latest = useRef(params.toString())
  useEffect(() => {
    latest.current = params.toString()
  }, [params])
  const set = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(latest.current)
      for (const [key, value] of Object.entries(patch)) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
      latest.current = next.toString()
      router.replace(latest.current ? `${pathname}?${latest.current}` : pathname, { scroll: false })
    },
    [pathname, router],
  )
  return {
    priority: pick<WishPriority>(WISH_PRIORITIES, params.get("priority")),
    sort: pick<WishSort>(SORTS, params.get("sort")) ?? "priority",
    add: pick<AddTab>(ADD_TABS, params.get("add")),
    setPriority: (p: WishPriority | null) => set({ priority: p }),
    setSort: (s: WishSort) => set({ sort: s === "priority" ? null : s }),
    openAdd: (tab: AddTab) => set({ add: tab }),
    closeAdd: () => set({ add: null }),
  }
}
