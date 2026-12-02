"use client"

import { useQuery } from "@tanstack/react-query"
import { useMemo } from "react"
import { qk } from "@/lib/api/keys"
import { booksApi } from "@/lib/api/resources"
import type { Book, BookSummary } from "@/lib/api/schemas"
import { emptyFilters, type BookFilters } from "@/lib/filters/codec"
import { selectRelated, seriesSiblings, type RelatedGroup } from "../lib/related"

const POOL_SIZE = 40

function searches(book: Pick<Book, "authors" | "tags" | "series_name">): BookFilters[] {
  const out: BookFilters[] = []
  if (book.authors[0]) out.push({ ...emptyFilters(), author: [book.authors[0]] })
  if (book.tags.length) out.push({ ...emptyFilters(), tag: book.tags.slice(0, 2) })
  if (book.series_name) out.push({ ...emptyFilters(), q: book.series_name })
  return out
}

async function fetchPool(book: Pick<Book, "authors" | "tags" | "series_name">, signal: AbortSignal): Promise<BookSummary[]> {
  const pages = await Promise.all(searches(book).map((f) => booksApi.list(f, { limit: POOL_SIZE, offset: 0 }, signal).catch(() => null)))
  const seen = new Map<string, BookSummary>()
  for (const page of pages) for (const b of page?.items ?? []) seen.set(b.id, b)
  return [...seen.values()]
}

export interface Related {
  groups: RelatedGroup[]
  siblings: BookSummary[]
  loading: boolean
}

/** Books from the same series, by the same author or sharing tags: a few small queries, grouped by `selectRelated`. */
export function useRelated(book: Book): Related {
  const { id, authors, tags, series_name } = book
  const query = useQuery({
    queryKey: [...qk.books.all, "related", id, authors[0] ?? "", tags.slice(0, 2), series_name ?? ""],
    queryFn: ({ signal }) => fetchPool({ authors, tags, series_name }, signal),
    staleTime: 60_000,
  })
  return useMemo(() => {
    const pool = query.data ?? []
    const siblings = seriesSiblings(book, pool)
    return { groups: selectRelated(book, pool, siblings), siblings, loading: query.isPending }
  }, [book, query.data, query.isPending])
}
