"use client"

import { useWindowVirtualizer } from "@tanstack/react-virtual"
import type { MouseEvent } from "react"
import { BookCover } from "@/components/codex/BookCover"
import { columnByKey } from "@/lib/book-columns"
import type { BookSummary } from "@/lib/api/schemas"
import { cn } from "@/lib/utils"
import type { SelectionApi } from "../../selection"
import { SelectMark, activateBook, authorLine } from "../shared"
import { useElementBox } from "../use-element-box"
import { renderCell } from "./cells"
import { needsDetail } from "./columns"
import { cardFields } from "./card-fields"
import { useRowDetails } from "./use-row-details"

interface ListCardsProps {
  books: BookSummary[]
  columns: readonly string[]
  onOpen: (book: BookSummary) => void
  selection: SelectionApi
  locale: string
}

/** Phones get a card per book: cover, title and author, plus the first few columns the owner chose. */
export function ListCards({ books, columns, onOpen, selection, locale }: ListCardsProps) {
  const { ref, box } = useElementBox()
  const fields = cardFields(columns)
  const virtualizer = useWindowVirtualizer({
    count: books.length,
    estimateSize: () => 128,
    getItemKey: (i) => books[i].id,
    overscan: 6,
    scrollMargin: box?.top ?? 0,
  })
  const items = box ? virtualizer.getVirtualItems() : []
  const details = useRowDetails(
    items.map((v) => books[v.index].id),
    needsDetail(fields),
  )

  return (
    <div ref={ref}>
      <div role="list" aria-label="Books" style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
        {items.map((v) => {
          const book = books[v.index]
          const detail = details.get(book.id)
          const row = detail ? { ...book, ...detail } : book
          const selected = selection.isSelected(book.id)
          const activate = (e: MouseEvent) => activateBook(book, e, selection, onOpen)
          return (
            <div
              key={book.id}
              ref={virtualizer.measureElement}
              data-index={v.index}
              role="listitem"
              style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${v.start - virtualizer.options.scrollMargin}px)` }}
            >
              <div onClick={activate} className={cn("mb-2 flex min-h-[7rem] cursor-pointer gap-3 border border-border p-3 shadow-paper", selected ? "bg-accent shadow-[inset_3px_0_0_var(--primary)]" : "bg-card")}>
                <div className="relative w-14 shrink-0 self-start">
                  <BookCover book={book} alt="" elevation="none" sizes="56px" />
                  {(selection.active || selected) && <SelectMark selected={selected} className="absolute top-1 left-1" />}
                </div>
                <div className="min-w-0 flex-1">
                  {selected && <span className="sr-only">Selected: </span>}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      activate(e)
                    }}
                    className="-my-1 block min-h-11 max-w-full text-left font-display text-base leading-snug font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="line-clamp-2">{book.title}</span>
                  </button>
                  {book.authors.length > 0 && <p className="truncate text-sm text-muted-foreground">{authorLine(book)}</p>}
                  {fields.length > 0 && (
                    <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
                      {fields.map((key) => (
                        <div key={key} className="min-w-0">
                          <dt className="eyebrow">{columnByKey(key)?.label ?? key}</dt>
                          <dd className="text-sm">{renderCell(key, row, { locale, density: "comfortable", loading: !detail, activate })}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
