import { dehydrate, HydrationBoundary, QueryClient } from "@tanstack/react-query"
import { qk } from "@/lib/api/keys"
import { booksApi, PAGE_SIZE, settingsApi } from "@/lib/api/resources"
import type { AppSettings, BookPage } from "@/lib/api/schemas"
import { parseFilters, type BookFilters } from "@/lib/filters/codec"
import { CollectionPage } from "./collection-page"
import { CollectionSkeleton } from "./collection-skeleton"

/** First page for SSR. A down backend must not break the page: the client refetches and shows the error state. */
export async function fetchInitialBooks(filters: BookFilters): Promise<BookPage | undefined> {
  try {
    return await booksApi.list(filters, { limit: PAGE_SIZE, offset: 0 })
  } catch {
    return undefined
  }
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/** Server component for `/`: parses the URL, prefetches page one, hands both to the client. */
export async function CollectionServer({ searchParams }: { searchParams: SearchParams }) {
  const filters = parseFilters(await searchParams)
  // The account's default view is public and decides what a fresh device opens with: prefetch it so the first paint
  // already shows that view instead of the app fallback.
  const queries = new QueryClient()
  const [initialPage] = await Promise.all([fetchInitialBooks(filters), queries.prefetchQuery({ queryKey: qk.settings, queryFn: settingsApi.get })])
  const defaultView = queries.getQueryData<AppSettings>(qk.settings)?.ui.default_view
  return (
    <HydrationBoundary state={dehydrate(queries)}>
      <CollectionPage initialFilters={filters} initialPage={initialPage} defaultView={defaultView} />
    </HydrationBoundary>
  )
}

export { CollectionSkeleton }
