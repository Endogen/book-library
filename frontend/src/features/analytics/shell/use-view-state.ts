"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback, useMemo } from "react"
import type { DateRange, FilterGroup } from "@/lib/api/schemas/analytics"
import { removeCross, toggleCross, type CrossFilter } from "../model/cross-filter"
import { applyViewState, emptyView, parseViewState, type CompareSwitch, type ViewState } from "../model/view-state"

const hrefWith = (pathname: string, params: URLSearchParams) => (params.size ? `${pathname}?${params.toString()}` : pathname)

export interface ViewActions {
  setFilter: (filter: FilterGroup) => void
  setRange: (range: DateRange | null) => void
  setCompare: (compare: CompareSwitch) => void
  toggleCross: (entry: CrossFilter, additive?: boolean) => void
  removeCross: (id: string) => void
  focusWidget: (id: string | null) => void
  /** Clears filter and cross-filters (keeps range / compare, which are not "filters"). */
  clearFilters: () => void
  reset: () => void
}

/** Dashboard view state (filter, range, compare, cross-filters, focused widget) kept in the URL. */
export function useViewState(): [ViewState, ViewActions] {
  const params = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  const key = params.toString()
  const view = useMemo(() => parseViewState(new URLSearchParams(key)), [key])
  const write = useCallback((next: ViewState) => router.replace(hrefWith(pathname, applyViewState(new URLSearchParams(key), next)), { scroll: false }), [key, pathname, router])
  const actions = useMemo<ViewActions>(
    () => ({
      setFilter: (filter) => write({ ...view, filter }),
      setRange: (range) => write({ ...view, range }),
      setCompare: (compare) => write({ ...view, compare }),
      toggleCross: (entry, additive) => write({ ...view, cross: toggleCross(view.cross, entry, additive) }),
      removeCross: (id) => write({ ...view, cross: removeCross(view.cross, id) }),
      focusWidget: (widget) => write({ ...view, widget }),
      clearFilters: () => write({ ...view, filter: emptyView().filter, cross: [] }),
      reset: () => write(emptyView()),
    }),
    [view, write],
  )
  return [view, actions]
}
