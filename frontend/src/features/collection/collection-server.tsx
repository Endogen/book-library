import { booksApi, PAGE_SIZE } from "@/lib/api/resources"
import type { BookPage } from "@/lib/api/schemas"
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
  const initialPage = await fetchInitialBooks(filters)
  return <CollectionPage initialFilters={filters} initialPage={initialPage} />
}

export { CollectionSkeleton }
