"use client"

import { useQueryClient, type InfiniteData } from "@tanstack/react-query"
import { useEffect } from "react"
import { qk } from "@/lib/api/keys"
import { booksApi } from "@/lib/api/resources"
import type { BookPage } from "@/lib/api/schemas"
import { neighborsOf, type Neighbors } from "./lib/swipe"

/**
 * The books around `bookId` in the list the user is browsing: the most recently refreshed cached
 * collection query that contains it. The neighbours' details are fetched ahead so stepping is instant.
 */
export function useNeighbors(bookId: string): Neighbors {
  const qc = useQueryClient()
  const lists = qc.getQueriesData<InfiniteData<BookPage>>({ queryKey: [...qk.books.all, "list"] })
  const hits = lists
    .map(([key, data]) => ({ ids: (data?.pages ?? []).flatMap((p) => p.items.map((b) => b.id)), at: qc.getQueryState(key)?.dataUpdatedAt ?? 0 }))
    .filter((l) => l.ids.includes(bookId))
    .sort((a, b) => b.at - a.at)
  const neighbors = neighborsOf(hits[0]?.ids ?? [], bookId)
  const { previous, next } = neighbors
  useEffect(() => {
    for (const id of [next, previous]) if (id) void qc.prefetchQuery({ queryKey: qk.books.detail(id), queryFn: ({ signal }) => booksApi.get(id, signal), staleTime: 60_000 })
  }, [qc, next, previous])
  return neighbors
}
