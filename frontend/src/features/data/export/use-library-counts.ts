"use client"

import { useQuery } from "@tanstack/react-query"
import { booksApi } from "@/lib/api/resources"
import { emptyFilters } from "@/lib/filters/codec"

/** Whole-library totals used to size an export: all books, and those with a digital copy. */
export function useLibraryCounts() {
  return useQuery({
    // Under the "books" prefix so every bulk edit / import refreshes it.
    queryKey: ["books", "counts"] as const,
    queryFn: async () => {
      const first = { limit: 1, offset: 0 }
      const [all, withFile] = await Promise.all([
        booksApi.list(emptyFilters(), first),
        booksApi.list({ ...emptyFilters(), has_file: true }, first),
      ])
      return { books: all.total, withFile: withFile.total }
    },
  })
}
