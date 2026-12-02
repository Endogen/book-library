"use client"

import { useQueries } from "@tanstack/react-query"
import { useMemo } from "react"
import { booksApi, qk, type Book } from "@/lib/api"

/**
 * Full books for the given ids, fetched only while `enabled` (a column that is not in the list
 * payload is showing). Callers pass the visible window, so a 2,000-book list never fans out.
 */
export function useRowDetails(ids: readonly string[], enabled: boolean): ReadonlyMap<string, Book> {
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: qk.books.detail(id),
      queryFn: ({ signal }: { signal: AbortSignal }) => booksApi.get(id, signal),
      enabled,
      staleTime: 60_000,
    })),
  })
  const key = results.map((r) => r.dataUpdatedAt).join()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` captures exactly which results changed
  return useMemo(() => new Map(results.flatMap((r) => (r.data ? [[r.data.id, r.data] as const] : []))), [key])
}
