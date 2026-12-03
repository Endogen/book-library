"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { booksApi } from "@/lib/api/resources"
import { qk } from "@/lib/api/keys"
import type { BookSummary } from "@/lib/api/schemas"
import { BULK_CONCURRENCY, applyTagEdit, mapLimit, summariseOutcome } from "./bulk-ops"
import { stashHandoff, toSelectionItem } from "./export-selection"

function useInvalidateBooks() {
  const qc = useQueryClient()
  return () => Promise.all([qc.invalidateQueries({ queryKey: qk.books.all }), qc.invalidateQueries({ queryKey: qk.facets })])
}

interface TagVariables {
  books: readonly BookSummary[]
  add?: string[]
  remove?: string[]
}

/** Add and/or remove tags on many books; books the edit would not change are not touched. */
export function useBulkTagging(onSettled?: (ok: boolean) => void) {
  const invalidate = useInvalidateBooks()
  return useMutation({
    mutationFn: async ({ books, add, remove }: TagVariables) => {
      const edits = books.flatMap((book) => {
        const tags = applyTagEdit(book.tags, { add, remove })
        return tags ? [{ id: book.id, tags }] : []
      })
      const results = await mapLimit(edits, BULK_CONCURRENCY, (edit) => booksApi.update(edit.id, { tags: edit.tags }))
      return { changed: edits.length, unchanged: books.length - edits.length, results }
    },
    onSuccess: ({ results, unchanged }, vars) => {
      const verb = vars.add ? "Tagged" : "Untagged"
      const outcome = summariseOutcome(verb, vars.add ? "tagged" : "untagged", results)
      if (outcome.ok) toast.success(unchanged ? `${outcome.message} ${unchanged} already matched.` : outcome.message)
      else toast.error(outcome.message)
      onSettled?.(outcome.ok)
    },
    onError: (error) => toast.error(error.message),
    onSettled: invalidate,
  })
}

/** Deletes books with bounded concurrency; reports partial failure instead of hiding it. */
export function useBulkDelete(onSettled?: (ok: boolean) => void) {
  const invalidate = useInvalidateBooks()
  return useMutation({
    mutationFn: async (ids: readonly string[]) => mapLimit(ids, BULK_CONCURRENCY, (id) => booksApi.remove(id)),
    onSuccess: (results) => {
      const outcome = summariseOutcome("Deleted", "deleted", results)
      if (outcome.ok) toast.success(outcome.message)
      else toast.error(outcome.message)
      onSettled?.(outcome.ok)
    },
    onError: (error) => toast.error(error.message),
    onSettled: invalidate,
  })
}

/** "Export selected": parks the books for the data page and goes there. */
export function useExportSelection() {
  const router = useRouter()
  return (books: readonly BookSummary[]) => {
    stashHandoff(books.map(toSelectionItem))
    router.push("/settings?tab=data&section=export&scope=selection")
  }
}
