"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useMemo } from "react"
import { PREVIEW_PARAM } from "@/features/book"
import { applyFilters, parseFilters, type BookFilters } from "@/lib/filters/codec"

/** Builds `pathname?qs`, omitting a dangling `?`. */
export function hrefWith(pathname: string, params: URLSearchParams): string {
  const qs = params.toString()
  return qs ? `${pathname}?${qs}` : pathname
}

/** Filters live in the URL. This is the only hook pages use to read/write them. */
export function useCollectionFilters() {
  const params = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  const key = params.toString()
  const filters = useMemo(() => parseFilters(new URLSearchParams(key)), [key])

  const setFilters = useCallback(
    (next: BookFilters) => router.replace(hrefWith(pathname, applyFilters(new URLSearchParams(key), next)), { scroll: false }),
    [key, pathname, router],
  )
  const update = useCallback((fn: (current: BookFilters) => BookFilters) => setFilters(fn(filters)), [filters, setFilters])
  return { filters, setFilters, update, params: key }
}

/** True when the current preview was opened by an in-app push (so closing can go back). Reset whenever no preview is open. */
let openedByPush = false

/** `?book=<id>` preview state: open pushes history, close pops it (or replaces on deep links). */
export function usePreviewParam() {
  const params = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  const id = params.get(PREVIEW_PARAM)

  // Closed some other way (the browser's Back): the pushed entry is gone, so a later deep-linked preview must not go back.
  useEffect(() => {
    if (!id) openedByPush = false
  }, [id])

  const open = useCallback(
    (bookId: string) => {
      const next = new URLSearchParams(params.toString())
      next.set(PREVIEW_PARAM, bookId)
      openedByPush = true
      router.push(hrefWith(pathname, next), { scroll: false })
    },
    [params, pathname, router],
  )
  const close = useCallback(() => {
    if (openedByPush) {
      openedByPush = false
      router.back()
      return
    }
    const next = new URLSearchParams(params.toString())
    next.delete(PREVIEW_PARAM)
    router.replace(hrefWith(pathname, next), { scroll: false })
  }, [params, pathname, router])
  return { id, open, close }
}
