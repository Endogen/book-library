"use client"

import { Skeleton } from "@/components/ui/skeleton"
import { useHydrated } from "@/hooks/use-hydrated"
import { useMediaQuery } from "@/hooks/use-media-query"
import { useSettings } from "@/lib/api"
import type { Sort } from "@/lib/filters/codec"
import { DEFAULT_SORT } from "@/lib/filters/codec"
import { useCollectionFilters } from "../use-collection-url"
import { ListCards } from "./list/ListCards"
import { ListTable } from "./list/ListTable"
import { ListToolbar } from "./list/ListToolbar"
import { useColumnConfig } from "./list/use-column-config"
import type { CollectionViewProps } from "./types"

/**
 * The ledger. At 768px and up a configurable, sortable, virtualised table (columns persisted per
 * owner/device); below it, one card per book. Sorting is the server's: headers set the `sort` URL param.
 */
export function ListView({ books, onOpen, selection, loading }: CollectionViewProps) {
  const hydrated = useHydrated()
  const cards = useMediaQuery("(max-width: 767px)")
  const { config, dispatch } = useColumnConfig()
  const { filters, update } = useCollectionFilters()
  const settings = useSettings()
  const locale = settings.data?.locale ?? "en"
  const sort: Sort = filters.sort ?? DEFAULT_SORT

  if (!hydrated || (loading && books.length === 0)) return <ListSkeleton />
  if (books.length === 0) return null
  return (
    <div>
      <ListToolbar books={books} config={config} dispatch={dispatch} locale={locale} cards={cards} />
      {cards ? (
        <ListCards books={books} columns={config.columns} onOpen={onOpen} selection={selection} locale={locale} />
      ) : (
        <ListTable books={books} onOpen={onOpen} selection={selection} config={config} dispatch={dispatch} sort={sort} onSort={(next) => update((f) => ({ ...f, sort: next }))} locale={locale} />
      )}
    </div>
  )
}

/** Ghost ledger rows. Also the static shell while the dynamic part streams. */
export function ListSkeleton({ rows = 10 }: { rows?: number }) {
  return (
    <div className="border border-border bg-card" aria-hidden="true">
      <div className="h-11 border-b-[3px] border-double border-rule-strong" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-16 items-center gap-4 border-b border-border px-4 last:border-0">
          <Skeleton className="h-11 w-8" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="hidden h-4 w-1/5 sm:block" />
          <Skeleton className="ml-auto hidden h-4 w-16 md:block" />
        </div>
      ))}
    </div>
  )
}
