import type { QueryClient } from "@tanstack/react-query"
import { booksApi, qk, type BookSummary } from "@/lib/api"
import { needsDetail, type ListRow } from "./columns"
import { downloadCsv, toCsv } from "./csv"

const CONCURRENCY = 6

/** Runs `task` over `items` with at most `limit` in flight. */
async function pool<T>(items: readonly T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const worker = async () => {
    while (next < items.length) await task(items[next++])
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

/** The loaded books with the full record merged in when a visible column needs it (fetched politely, cached). */
async function withDetails(books: readonly BookSummary[], columns: readonly string[], client: QueryClient): Promise<ListRow[]> {
  if (!needsDetail(columns)) return [...books]
  const full = new Map<string, ListRow>()
  await pool(books, CONCURRENCY, async (book) => {
    const detail = await client.fetchQuery({ queryKey: qk.books.detail(book.id), queryFn: ({ signal }) => booksApi.get(book.id, signal), staleTime: 60_000 })
    full.set(book.id, { ...book, ...detail })
  })
  return books.map((b) => full.get(b.id) ?? b)
}

/** Downloads the visible columns of the loaded books as a CSV file. */
export async function exportVisibleColumns(books: readonly BookSummary[], columns: readonly string[], locale: string, client: QueryClient): Promise<void> {
  const rows = await withDetails(books, columns, client)
  const stamp = new Date().toISOString().slice(0, 10)
  downloadCsv(`codex-books-${stamp}.csv`, toCsv(columns, rows, locale))
}
