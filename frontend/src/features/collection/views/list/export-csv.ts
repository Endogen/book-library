import type { QueryClient } from "@tanstack/react-query"
import { BULK_CONCURRENCY, mapLimit } from "@/features/bulk/bulk-ops"
import { booksApi, qk, type BookSummary } from "@/lib/api"
import { needsDetail, type ListRow } from "./columns"
import { downloadCsv, toCsv } from "./csv"

/** The loaded books with the full record merged in when a visible column needs it (fetched politely, cached). */
async function withDetails(books: readonly BookSummary[], columns: readonly string[], client: QueryClient): Promise<ListRow[]> {
  if (!needsDetail(columns)) return [...books]
  const results = await mapLimit(books, BULK_CONCURRENCY, async (book): Promise<ListRow> => {
    const detail = await client.fetchQuery({ queryKey: qk.books.detail(book.id), queryFn: ({ signal }) => booksApi.get(book.id, signal), staleTime: 60_000 })
    return { ...book, ...detail }
  })
  const failed = results.find((r) => !r.ok)
  if (failed && !failed.ok) throw failed.error
  return results.flatMap((r) => (r.ok ? [r.value] : []))
}

/** Downloads the visible columns of the loaded books as a CSV file. */
export async function exportVisibleColumns(books: readonly BookSummary[], columns: readonly string[], locale: string, client: QueryClient): Promise<void> {
  const rows = await withDetails(books, columns, client)
  const stamp = new Date().toISOString().slice(0, 10)
  downloadCsv(`codex-books-${stamp}.csv`, toCsv(columns, rows, locale))
}
