"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"
import { forgetDeletedBooks, invalidateBooks } from "@/lib/api/hooks"
import { booksApi } from "@/lib/api/resources"
import type { BookSummary } from "@/lib/api/schemas"
import type { BookFilters } from "@/lib/filters/codec"
import { describeDeleteTotals, describeTagTotals, inBulkParts, sumTagReplies } from "./bulk-ops"
import { MAX_EXPORT_IDS, stashHandoff } from "./export-selection"
import { GATHER_PAGE, gatherSelectionItems } from "./gather-selection"

interface TagVariables {
  ids: readonly string[]
  add?: string[]
  remove?: string[]
}

/**
 * Add or remove tags on many books with `POST /books/bulk/tags` (one transaction per 10,000 books; the server decides what
 * changes, case-insensitively, with the same rule as MCP's add_tags / remove_tags).
 */
export function useBulkTagging(onSettled?: (ok: boolean) => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ ids, add, remove }: TagVariables) => sumTagReplies(await inBulkParts(ids, (part) => booksApi.bulkTags({ ids: part, add, remove }))),
    onSuccess: (totals, vars) => {
      toast.success(describeTagTotals(vars.add ? "Tagged" : "Untagged", totals))
      onSettled?.(true)
    },
    onError: (error) => {
      toast.error(error.message)
      onSettled?.(false)
    },
    onSettled: () => invalidateBooks(qc),
  })
}

/**
 * Deletes books with `POST /books/bulk/delete`: all or nothing per request, so a failure leaves the library (and the
 * selection) as it was. A deleted book's detail is forgotten, not refetched into a 404.
 */
export function useBulkDelete(onSettled?: (ok: boolean) => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (ids: readonly string[]) => {
      const replies = await inBulkParts(ids, (part) => booksApi.bulkDelete(part))
      return { deleted: replies.reduce((n, r) => n + r.deleted, 0), missing: replies.reduce((n, r) => n + r.missing.length, 0) }
    },
    onSuccess: ({ deleted, missing }) => {
      toast.success(describeDeleteTotals(deleted, missing))
      onSettled?.(true)
    },
    onError: (error) => {
      toast.error(error.message)
      onSettled?.(false)
    },
    onSettled: (_results, _error, ids) => forgetDeletedBooks(qc, ids),
  })
}

export interface ExportSelectionInput {
  ids: readonly string[]
  /** What the collection has loaded (reused instead of fetched). */
  loaded: readonly BookSummary[]
  /** The collection's filters: every selected book is in this list. */
  filters: BookFilters
}

/** "Export selected": gathers the chosen books' details, parks them for the data page and goes there. */
export function useExportSelection() {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const run = async ({ ids, loaded, filters }: ExportSelectionInput) => {
    if (ids.length > MAX_EXPORT_IDS) return void toast.error(`Export at most ${MAX_EXPORT_IDS.toLocaleString()} books at once, or export the whole collection.`)
    setPending(true)
    try {
      const items = await gatherSelectionItems(ids, loaded, (offset) => booksApi.list(filters, { limit: GATHER_PAGE, offset }))
      if (!stashHandoff(items)) return void toast.error("The browser refused to hand the selection over; choose the books on the export page instead.")
      router.push("/settings?tab=data&section=export&scope=selection")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The selection could not be prepared.")
    } finally {
      setPending(false)
    }
  }
  return { run, pending }
}
