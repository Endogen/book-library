import type { BookPage, BookSummary } from "@/lib/api/schemas"
import { toSelectionItem, type SelectionItem } from "./export-selection"

/** The API's largest page. */
export const GATHER_PAGE = 200

function fromLoaded(wanted: ReadonlySet<string>, loaded: readonly BookSummary[]): Map<string, SelectionItem> {
  const found = new Map<string, SelectionItem>()
  for (const book of loaded) if (wanted.has(book.id)) found.set(book.id, toSelectionItem(book))
  return found
}

function isLastPage(page: BookPage, offset: number): boolean {
  return page.items.length === 0 || offset + page.items.length >= page.total
}

/**
 * The export screen shows each chosen book (title, cover, digital copy), but "select all" chose books the collection has
 * not loaded yet. Loaded ones are reused; the rest come from paging the same filtered list (`fetchPage`), stopping as soon as
 * every id is found. Keeps the order of `ids`; an id the list no longer returns (deleted meanwhile) is dropped.
 */
export async function gatherSelectionItems(ids: readonly string[], loaded: readonly BookSummary[], fetchPage: (offset: number) => Promise<BookPage>): Promise<SelectionItem[]> {
  const wanted = new Set(ids)
  const found = fromLoaded(wanted, loaded)
  for (let offset = 0; found.size < wanted.size; offset += GATHER_PAGE) {
    const page = await fetchPage(offset)
    for (const book of page.items) if (wanted.has(book.id)) found.set(book.id, toSelectionItem(book))
    if (isLastPage(page, offset)) break
  }
  return ids.flatMap((id) => found.get(id) ?? [])
}
