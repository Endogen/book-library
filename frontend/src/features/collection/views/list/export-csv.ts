import type { QueryClient } from "@tanstack/react-query"
import { BULK_CONCURRENCY, abortError, mapLimit, raceAbort } from "@/features/bulk"
import { booksApi, qk, type BookSummary } from "@/lib/api"
import { localDateStamp } from "@/lib/time"
import { needsDetail, type ListRow } from "./columns"
import { downloadCsv, toCsv } from "./csv"

export interface ExportOptions {
  /** Aborting stops the fetches and saves nothing; the export rejects with an AbortError. */
  signal?: AbortSignal
  /** Called with 0 of N when the fetching starts, then once more as each book's record arrives. */
  onProgress?: (done: number, total: number) => void
}

/**
 * The loaded books with the full record merged in when a visible column needs it (fetched politely, cached). A cancel
 * stops waiting at once and starts no further fetch; requests already in flight finish into the shared cache, which the
 * list's own rows read from, so they are not torn down with the export.
 */
async function withDetails(books: readonly BookSummary[], columns: readonly string[], client: QueryClient, { signal, onProgress }: ExportOptions): Promise<ListRow[]> {
  if (!needsDetail(columns)) return [...books]
  let done = 0
  onProgress?.(done, books.length)
  const fetchDetail = async (book: BookSummary): Promise<ListRow> => {
    const request = client.fetchQuery({ queryKey: qk.books.detail(book.id), queryFn: ({ signal: own }) => booksApi.get(book.id, own), staleTime: 60_000 })
    const detail = await (signal ? raceAbort(request, signal) : request)
    onProgress?.(++done, books.length)
    return { ...book, ...detail }
  }
  const results = await mapLimit(books, BULK_CONCURRENCY, fetchDetail, signal)
  const failed = results.find((r) => !r.ok)
  if (failed && !failed.ok) throw failed.error
  return results.flatMap((r) => (r.ok ? [r.value] : []))
}

/** Downloads the visible columns of the loaded books as a CSV file, unless it is cancelled first. */
export async function exportVisibleColumns(books: readonly BookSummary[], columns: readonly string[], locale: string, client: QueryClient, options: ExportOptions = {}): Promise<void> {
  const rows = await withDetails(books, columns, client, options)
  // Last look before anything is written: a cancel that raced the final fetch still means no file.
  if (options.signal?.aborted) throw abortError()
  downloadCsv(`codex-books-${localDateStamp()}.csv`, toCsv(columns, rows, locale))
}
