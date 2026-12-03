"use client"

import { memo } from "react"
import type { BookSummary } from "@/lib/api/schemas"
import { authorLine } from "../shared"
import { ShelfBookItem, type ShelfBookHandlers } from "./ShelfBook"
import { PeekCard } from "./PeekCard"
import { neighbourShift, pullOutShift, rowHeight, type ShelfRow } from "./pack"

interface ShelfRowViewProps extends ShelfBookHandlers {
  row: ShelfRow
  rowIndex: number
  width: number
  activeId: string | null
  touch: boolean
  selectedIds: ReadonlySet<string>
  selecting: boolean
  /** Id of the book that holds the roving tabindex. */
  tabbableId: string | null
}

const labelOf = (book: BookSummary) => `${book.title}${book.authors.length ? ` by ${authorLine(book)}` : ""}`

/** Higher near the middle of the shelf: neighbours then hide the sliver of a book's far side, like real depth. */
function stack(x: number, width: number, rowWidth: number): number {
  return 1 + Math.round(300 * (1 - Math.abs(x + width / 2 - rowWidth / 2) / (rowWidth / 2)))
}

function ShelfRowViewImpl({ row, rowIndex, width, activeId, touch, selectedIds, selecting, tabbableId, ...handlers }: ShelfRowViewProps) {
  const activeIndex = activeId ? row.items.findIndex((i) => i.book.id === activeId) : -1
  const active = activeIndex >= 0 ? row.items[activeIndex] : null
  const last = row.items[row.items.length - 1]
  // the leaning book rests against the bookend's top corner: where its edge is at that height, not at the book's full height
  const bookendHeight = Math.min(150, last.height * 0.6)
  const bookendLeft = last.x + last.width + (last.lean ? Math.round(bookendHeight * Math.tan((last.lean * Math.PI) / 180)) : 0) + 1
  return (
    <div className="cx-bay" style={{ height: rowHeight(row) }} role="group" aria-label={row.label ? `${row.label}, shelf` : `Shelf ${rowIndex + 1}`}>
      <div className="cx-back" />
      <div className="cx-glow" />
      <div className="cx-board">
        <div className="cx-board-top" />
        <div className="cx-board-front" />
      </div>
      <div className="cx-wall cx-wall-l" style={{ width: row.inset }} />
      <div className="cx-wall cx-wall-r" style={{ width: row.inset }} />
      {row.label && (
        <div className="cx-plate" style={{ left: row.inset + 16 }}>
          {row.label}
          <span className="cx-plate-count">{row.items.length}</span>
        </div>
      )}
      <div className="cx-books">
        {row.bookend && <i className="cx-bookend" style={{ left: bookendLeft, height: bookendHeight }} />}
        {row.items.map((item, col) => (
          <ShelfBookItem
            key={item.book.id}
            item={item}
            rowWidth={width}
            zIndex={item === active ? 5000 : stack(item.x, item.width, width)}
            shift={neighbourShift(col, activeIndex < 0 ? null : activeIndex)}
            edge={item === active ? pullOutShift(item, width, row.inset) : 0}
            active={item === active}
            selected={selectedIds.has(item.book.id)}
            selecting={selecting}
            tabbable={tabbableId ? item.book.id === tabbableId : rowIndex === 0 && col === 0}
            row={rowIndex}
            col={col}
            label={labelOf(item.book)}
            {...handlers}
          />
        ))}
        {active && <PeekCard item={active} rowWidth={width} inset={row.inset} touch={touch} />}
      </div>
    </div>
  )
}

export const ShelfRowView = memo(ShelfRowViewImpl)
