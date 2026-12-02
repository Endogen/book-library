"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Spine } from "@/components/codex/Spine"
import { Skeleton } from "@/components/ui/skeleton"
import { spineMetrics } from "@/lib/book-visuals"
import type { BookSummary } from "@/lib/api/schemas"
import { cn } from "@/lib/utils"
import type { CollectionViewProps } from "./types"
import { activateBook, authorLine } from "./shared"

const SCALE = 1.7
const GAP = 3
const SIDE_PADDING = 32

/** Greedy line-breaking of spines into shelves of a given pixel width. */
export function packShelves(books: BookSummary[], width: number): BookSummary[][] {
  const shelves: BookSummary[][] = []
  let row: BookSummary[] = []
  let used = 0
  for (const book of books) {
    const w = spineMetrics(book, SCALE).width + GAP
    if (row.length > 0 && used + w > width - SIDE_PADDING) {
      shelves.push(row)
      row = []
      used = 0
    }
    row.push(book)
    used += w
  }
  if (row.length) shelves.push(row)
  return shelves
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(960)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.observe(el)
    setWidth(el.clientWidth || 960)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

/**
 * PLACEHOLDER (wave 1): spines on flat planks, no perspective or hover choreography.
 * The Shelf wave replaces this entry in views/registry.ts with the CSS-3D bookcase.
 */
export function ShelfView({ books, onOpen, selection, loading }: CollectionViewProps) {
  const { ref, width } = useWidth()
  const shelves = useMemo(() => packShelves(books, width), [books, width])
  if (loading && books.length === 0) return <ShelfSkeleton />
  return (
    <div ref={ref} className="space-y-1" aria-label="Bookshelves" role="list">
      {shelves.map((shelf, i) => (
        <div key={i} role="listitem" className="relative">
          <div className="flex items-end justify-start gap-[3px] px-4 pt-6">
            {shelf.map((book) => {
              const selected = selection.isSelected(book.id)
              return (
                <button
                  key={book.id}
                  type="button"
                  title={`${book.title} — ${authorLine(book)}`}
                  aria-label={`${book.title}${book.authors.length ? ` by ${authorLine(book)}` : ""}`}
                  aria-pressed={selection.active ? selected : undefined}
                  onClick={(e) => activateBook(book, e, selection, onOpen)}
                  className={cn(
                    "origin-bottom outline-none transition-transform duration-200 ease-[var(--ease-paper)] hover:-translate-y-2 focus-visible:-translate-y-2 focus-visible:ring-2 focus-visible:ring-ring",
                    selected && "-translate-y-3 ring-2 ring-primary",
                  )}
                >
                  <Spine book={book} scale={SCALE} />
                </button>
              )
            })}
          </div>
          <div className="h-3.5 bg-[linear-gradient(180deg,#8a6a43,#5e4529_60%,#3d2c19)] shadow-[0_8px_10px_-6px_rgb(var(--shadow-rgb)/0.5),inset_0_1px_0_rgb(255_255_255/0.25)]" />
          <div className="h-1.5 bg-[linear-gradient(180deg,rgb(0_0_0/0.25),transparent)]" />
        </div>
      ))}
    </div>
  )
}

export function ShelfSkeleton({ shelves = 3 }: { shelves?: number }) {
  return (
    <div className="space-y-1" aria-hidden="true">
      {Array.from({ length: shelves }, (_, i) => (
        <div key={i}>
          <div className="flex items-end gap-1 px-4 pt-6">
            {Array.from({ length: 18 }, (_, j) => (
              <Skeleton key={j} className="w-8" style={{ height: 240 + ((i * 7 + j * 13) % 5) * 14 }} />
            ))}
          </div>
          <div className="h-3.5 bg-muted" />
        </div>
      ))}
    </div>
  )
}
