"use client"

import { useMutation } from "@tanstack/react-query"
import { useEffect } from "react"
import { toast } from "sonner"
import { booksApi } from "@/lib/api/resources"
import { serializeFilters, type BookFilters } from "@/lib/filters/codec"
import { useSelectionStore } from "./selection"

/** Which result a selection belongs to: the filters, not the order (sorting keeps the same books). */
export function selectionScope(filters: BookFilters): string {
  return serializeFilters({ ...filters, sort: undefined }).toString()
}

/**
 * "Select all" means the whole filtered result, not only the pages loaded so far. When everything is loaded it selects at
 * once; otherwise it asks `GET /books/ids` (same filters and `q` as the list) and `pending` is true meanwhile. A reply for
 * filters the owner has since changed is dropped by the store.
 */
export function useSelectAllMatching(filters: BookFilters, total: number) {
  const store = useSelectionStore()
  const scope = selectionScope(filters)
  useEffect(() => store.setScope(scope), [store, scope])
  const fetchIds = useMutation({
    mutationFn: async (vars: { filters: BookFilters; scope: string }) => (await booksApi.ids(vars.filters)).ids,
    onSuccess: (ids, vars) => store.selectMatching(ids, vars.scope),
    onError: (error) => toast.error(`Could not select every book: ${error.message}`),
  })
  const run = () => {
    if (store.getState().order.length >= total) store.selectAll()
    else fetchIds.mutate({ filters, scope })
  }
  return { run, pending: fetchIds.isPending && fetchIds.variables?.scope === scope }
}
