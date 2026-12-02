"use client"

import { useQueries } from "@tanstack/react-query"
import { useEffect, useMemo, useState } from "react"
import { clearHandoff, mergeSelection, parseIdsParam, readHandoff, toSelectionItem, type SelectionItem } from "@/features/bulk/export-selection"
import { qk } from "@/lib/api/keys"
import { booksApi } from "@/lib/api/resources"

/** `?ids=` is for sharing small selections; hydrating each id is one request, so cap it. */
const MAX_URL_IDS = 50

/**
 * The books chosen for export. Three sources merge: the collection's hand-off (one-shot), `?ids=`, and what the
 * owner adds in the picker. Removals win over every source.
 */
export function useExportSelection(idsParam: string | null) {
  const [handoff] = useState(readHandoff)
  const [added, setAdded] = useState<SelectionItem[]>([])
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => clearHandoff(), [])

  const urlIds = useMemo(() => parseIdsParam(idsParam).slice(0, MAX_URL_IDS), [idsParam])
  const known = useMemo(() => new Set(handoff.map((i) => i.id)), [handoff])
  const hydrated = useQueries({
    queries: urlIds
      .filter((id) => !known.has(id))
      .map((id) => ({ queryKey: qk.books.detail(id), queryFn: ({ signal }: { signal: AbortSignal }) => booksApi.get(id, signal), staleTime: 60_000 })),
    // Structurally shared by TanStack, so `items` keeps its identity until a book actually arrives.
    combine: (results) => ({ items: results.flatMap((q) => (q.data ? [toSelectionItem(q.data)] : [])), pending: results.some((q) => q.isPending) }),
  })

  const items = useMemo(() => mergeSelection(mergeSelection(handoff, hydrated.items), added).filter((i) => !removed.has(i.id)), [handoff, hydrated.items, added, removed])

  return {
    items,
    loadingFromUrl: hydrated.pending,
    add: (more: readonly SelectionItem[]) => {
      setAdded((prev) => mergeSelection(prev, more))
      setRemoved((prev) => new Set([...prev].filter((id) => !more.some((m) => m.id === id))))
    },
    remove: (id: string) => setRemoved((prev) => new Set(prev).add(id)),
    clear: () => {
      setAdded([])
      setRemoved(new Set([...handoff.map((i) => i.id), ...urlIds, ...added.map((i) => i.id)]))
    },
  }
}
