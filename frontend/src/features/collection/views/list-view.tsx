"use client"

import { BookCover } from "@/components/codex/BookCover"
import { RarityBadge } from "@/components/codex/RarityBadge"
import { RatingStars } from "@/components/codex/RatingStars"
import { Skeleton } from "@/components/ui/skeleton"
import { humanize } from "@/lib/filters/codec"
import { cn } from "@/lib/utils"
import type { CollectionViewProps } from "./types"
import { SelectMark, activateBook, authorLine, publishedYear } from "./shared"

/**
 * PLACEHOLDER (wave 1): a simple ledger table. The List wave replaces it with the
 * TanStack Table version (configurable/reorderable/resizable columns, virtualised).
 */
export function ListView({ books, onOpen, selection, loading }: CollectionViewProps) {
  if (loading && books.length === 0) return <ListSkeleton />
  return (
    <div className="overflow-x-auto border border-border bg-card shadow-paper">
      <table className="ledger w-full text-sm">
        <caption className="sr-only">Books in the collection</caption>
        <thead>
          <tr>
            <th scope="col" className="w-10 px-3 py-2.5">
              <span className="sr-only">Select</span>
            </th>
            <th scope="col" className="w-14 py-2.5" aria-label="Cover" />
            <th scope="col" className="px-3 py-2.5">Title</th>
            <th scope="col" className="hidden px-3 py-2.5 md:table-cell">Author</th>
            <th scope="col" className="hidden px-3 py-2.5 text-right lg:table-cell">Year</th>
            <th scope="col" className="hidden px-3 py-2.5 text-right lg:table-cell">Pages</th>
            <th scope="col" className="hidden px-3 py-2.5 sm:table-cell">Rating</th>
            <th scope="col" className="hidden px-3 py-2.5 xl:table-cell">Status</th>
            <th scope="col" className="hidden px-3 py-2.5 xl:table-cell">Rarity</th>
          </tr>
        </thead>
        <tbody>
          {books.map((book) => {
            const selected = selection.isSelected(book.id)
            return (
              <tr
                key={book.id}
                aria-selected={selection.active ? selected : undefined}
                onClick={(e) => activateBook(book, e, selection, onOpen)}
                className={cn("cursor-pointer", selected && "bg-accent!")}
              >
                <td className="px-3 py-2">
                  <SelectMark selected={selected} className={cn(!selection.active && !selected && "opacity-0")} />
                </td>
                <td className="py-2">
                  <BookCover book={book} alt="" elevation="none" className="w-9" sizes="36px" />
                </td>
                <td className="px-3 py-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      activateBook(book, e, selection, onOpen)
                    }}
                    className="text-left font-display text-[0.9375rem] font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {book.title}
                  </button>
                  {book.subtitle && <p className="line-clamp-1 text-xs text-muted-foreground">{book.subtitle}</p>}
                  <p className="text-xs text-muted-foreground md:hidden">{authorLine(book)}</p>
                </td>
                <td className="hidden px-3 py-2 md:table-cell">{authorLine(book) || "—"}</td>
                <td className="numeric hidden px-3 py-2 text-right lg:table-cell">{publishedYear(book.published_date)}</td>
                <td className="numeric hidden px-3 py-2 text-right lg:table-cell">{book.page_count ?? "—"}</td>
                <td className="hidden px-3 py-2 sm:table-cell">
                  <RatingStars value={book.rating} size={13} />
                </td>
                <td className="hidden px-3 py-2 capitalize xl:table-cell">{book.read_status ? humanize(book.read_status) : "—"}</td>
                <td className="hidden px-3 py-2 xl:table-cell">{book.rarity ? <RarityBadge rarity={book.rarity} /> : "—"}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function ListSkeleton({ rows = 10 }: { rows?: number }) {
  return (
    <div className="border border-border bg-card" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-border p-3 last:border-0">
          <Skeleton className="h-14 w-9" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  )
}
