"use client"

import { BookCover } from "@/components/codex/BookCover"
import { RatingStars } from "@/components/codex/RatingStars"
import { Ribbon } from "@/components/codex/Ribbon"
import { Skeleton } from "@/components/ui/skeleton"
import type { BookSummary } from "@/lib/api/schemas"
import { cn } from "@/lib/utils"
import type { CollectionViewProps } from "./types"
import { SelectMark, activateBook, authorLine } from "./shared"

const GRID = "grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] sm:gap-x-6"

function StatusRibbon({ status }: { status: BookSummary["read_status"] }) {
  if (status === "reading") return <Ribbon tone="forest" length={34} title="Currently reading" className="absolute top-0 right-3 z-10" />
  if (status === "unread") return <Ribbon tone="oxblood" length={34} title="Unread" className="absolute top-0 right-3 z-10" />
  return null
}

/**
 * PLACEHOLDER (wave 1): a plain responsive cover grid. The Library wave replaces this
 * entry in views/registry.ts with the Steam-style grid (hover tilt/glare, grouping rails).
 */
export function LibraryView({ books, onOpen, selection, loading }: CollectionViewProps) {
  if (loading && books.length === 0) return <LibrarySkeleton />
  return (
    <ul className={GRID} aria-label="Books">
      {books.map((book, index) => {
        const selected = selection.isSelected(book.id)
        return (
          <li key={book.id} className="group/book relative">
            <button
              type="button"
              onClick={(e) => activateBook(book, e, selection, onOpen)}
              aria-label={`${book.title}${book.authors.length ? ` by ${authorLine(book)}` : ""}`}
              aria-pressed={selection.active ? selected : undefined}
              className="block w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
            >
              <span className="relative block">
                <BookCover
                  book={book}
                  alt=""
                  priority={index < 6}
                  elevation="paper"
                  className={cn(
                    "transition-[transform,box-shadow] duration-300 ease-[var(--ease-paper)] group-hover/book:-translate-y-1.5 group-hover/book:shadow-lifted group-focus-within/book:-translate-y-1.5",
                    selected && "ring-2 ring-primary ring-offset-2 ring-offset-background",
                  )}
                />
                <StatusRibbon status={book.read_status} />
              </span>
              <span className="mt-3 block">
                <span className="line-clamp-2 font-display text-[0.9375rem] leading-snug font-medium">{book.title}</span>
                <span className="mt-0.5 line-clamp-1 block text-xs text-muted-foreground">{authorLine(book) || "Unknown author"}</span>
                {book.rating !== null && <RatingStars value={book.rating} size={12} className="mt-1.5" />}
              </span>
            </button>
            <SelectMark
              selected={selected}
              className={cn(
                "pointer-events-none absolute top-2 left-2 z-10 opacity-0 transition-opacity group-hover/book:opacity-100",
                (selection.active || selected) && "opacity-100",
              )}
            />
          </li>
        )
      })}
    </ul>
  )
}

export function LibrarySkeleton({ count = 12 }: { count?: number }) {
  return (
    <div className={GRID} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <Skeleton className="aspect-[2/3] w-full" />
          <Skeleton className="mt-3 h-4 w-4/5" />
          <Skeleton className="mt-1.5 h-3 w-1/2" />
        </div>
      ))}
    </div>
  )
}
