"use client"

import { useInfiniteQuery, type InfiniteData, type UseInfiniteQueryResult } from "@tanstack/react-query"
import { Plus, Search } from "lucide-react"
import { useId, useState } from "react"
import { BookCover } from "@/components/codex/BookCover"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { MAX_EXPORT_IDS, toSelectionItem, type SelectionItem } from "@/features/bulk/export-selection"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import type { BookPage, BookSummary } from "@/lib/api/schemas"
import { booksApi } from "@/lib/api/resources"
import { emptyFilters } from "@/lib/filters/codec"
import { pluralize } from "@/lib/format"

const PAGE = 50
/** The API caps one page at 200 rows. */
const FETCH_ALL_PAGE = 200

function PickerRow({ book, checked, onToggle }: { book: BookSummary; checked: boolean; onToggle: () => void }) {
  const id = useId()
  return (
    <li>
      <label htmlFor={id} className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-accent/60 has-[:focus-visible]:bg-accent">
        <Checkbox id={id} checked={checked} onCheckedChange={onToggle} aria-label={`Include ${book.title}`} />
        <BookCover book={book} alt="" elevation="none" sizes="40px" className="w-8 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{book.title}</span>
          <span className="block truncate text-xs text-muted-foreground">{book.authors.join(", ") || "Unknown author"}</span>
        </span>
        {book.has_file && <span className="eyebrow shrink-0">File</span>}
      </label>
    </li>
  )
}

interface BookPickerProps {
  selected: ReadonlySet<string>
  onAdd: (items: SelectionItem[]) => void
  onRemove: (id: string) => void
}

type PickerQuery = UseInfiniteQueryResult<InfiniteData<BookPage>>

function ListStatus({ query, q, empty }: { query: PickerQuery; q: string; empty: boolean }) {
  if (query.isPending) return <p className="p-4 text-sm text-muted-foreground">Searching…</p>
  if (query.isError) return <p className="p-4 text-sm text-destructive">Search failed. Try again.</p>
  if (empty) return <p className="p-4 text-sm text-muted-foreground">{q ? `No books match "${q}".` : "Your library is empty."}</p>
  return null
}

function ResultsList({ query, q, selected, onAdd, onRemove }: BookPickerProps & { query: PickerQuery; q: string }) {
  const books = query.data?.pages.flatMap((p) => p.items) ?? []
  const total = query.data?.pages[0]?.total ?? 0
  const toggle = (book: BookSummary) => (selected.has(book.id) ? onRemove(book.id) : onAdd([toSelectionItem(book)]))
  return (
    <div className="max-h-80 overflow-y-auto border border-border bg-paper-raised" role="region" aria-label="Search results" tabIndex={0}>
      <ListStatus query={query} q={q} empty={books.length === 0} />
      <ul className="divide-y divide-border">
        {books.map((book) => (
          <PickerRow key={book.id} book={book} checked={selected.has(book.id)} onToggle={() => toggle(book)} />
        ))}
      </ul>
      {query.hasNextPage && (
        <div className="border-t border-border p-2 text-center">
          <Button type="button" variant="ghost" onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
            {query.isFetchingNextPage && <Spinner />} Show more ({books.length} of {total})
          </Button>
        </div>
      )}
    </div>
  )
}

/** Fetches every page of the current search (the API caps a page at 200 rows). */
function useAddAllMatches(q: string, total: number, onAdd: (items: SelectionItem[]) => void) {
  const [gathering, setGathering] = useState(false)
  const addAll = async () => {
    setGathering(true)
    try {
      const all: SelectionItem[] = []
      for (let offset = 0; offset < Math.min(total, MAX_EXPORT_IDS); offset += FETCH_ALL_PAGE) {
        const page = await booksApi.list({ ...emptyFilters(), q: q || undefined }, { limit: FETCH_ALL_PAGE, offset })
        all.push(...page.items.map(toSelectionItem))
      }
      onAdd(all)
    } finally {
      setGathering(false)
    }
  }
  return { gathering, addAll }
}

/** Search the whole library and tick books for export. */
export function BookPicker({ selected, onAdd, onRemove }: BookPickerProps) {
  const [text, setText] = useState("")
  const q = useDebouncedValue(text.trim(), 250)
  const query = useInfiniteQuery({
    queryKey: ["books", "picker", q] as const,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => booksApi.list({ ...emptyFilters(), q: q || undefined }, { limit: PAGE, offset: pageParam }, signal),
    getNextPageParam: (last) => (last.offset + last.items.length < last.total ? last.offset + last.items.length : undefined),
  })
  const total = query.data?.pages[0]?.total ?? 0
  const { gathering, addAll } = useAddAllMatches(q, total, onAdd)

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search title, author, ISBN" aria-label="Search books to export" className="pl-9" />
        </div>
        <Button type="button" variant="outline" onClick={addAll} disabled={total === 0 || gathering}>
          {gathering ? <Spinner /> : <Plus aria-hidden="true" />} Add all {pluralize(total, "match", "matches")}
        </Button>
      </div>
      <ResultsList query={query} q={q} selected={selected} onAdd={onAdd} onRemove={onRemove} />
    </div>
  )
}
