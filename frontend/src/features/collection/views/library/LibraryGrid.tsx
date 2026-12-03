"use client"

import { useWindowVirtualizer } from "@tanstack/react-virtual"
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react"
import type { BookSummary } from "@/lib/api/schemas"
import { NAV_KEYS, liveTabStop, moveFocus } from "../roving"
import { GRID_GAP, chunk, gridMetrics, type Density } from "./grid-layout"
import { focusPosterWhenMounted } from "./focus"
import { PosterCard, type PosterHandlers } from "./PosterCard"

interface LibraryGridProps extends PosterHandlers {
  books: BookSummary[]
  width: number
  top: number
  density: Density
  activeId: string | null
  selectedIds: ReadonlySet<string>
  selecting: boolean
}

/** Virtualised cover grid: rows of posters sized from the container width and density. */
export function LibraryGrid({ books, width, top, density, activeId, selectedIds, selecting, ...handlers }: LibraryGridProps) {
  const metrics = useMemo(() => gridMetrics(width, density), [width, density])
  const rows = useMemo(() => chunk(books, metrics.cols), [books, metrics.cols])
  const centers = useMemo(() => rows.map((r) => r.map((_, i) => i)), [rows])
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const tabbableId = liveTabStop(focusedId, books)

  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => metrics.rowHeight,
    getItemKey: (i) => rows[i][0].id,
    overscan: 2,
    scrollMargin: top,
  })
  useEffect(() => virtualizer.measure(), [metrics.rowHeight, virtualizer])

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const target = (e.target as Element).closest<HTMLElement>("[data-poster]")
      if (!target || !NAV_KEYS.has(e.key)) return
      const next = moveFocus(e.key, { row: Number(target.dataset.row), col: Number(target.dataset.col) }, centers, e.ctrlKey || e.metaKey)
      e.preventDefault()
      if (!next) return
      const id = rows[next.row][next.col].id
      setFocusedId(id)
      virtualizer.scrollToIndex(next.row, { align: "auto" })
      focusPosterWhenMounted(id)
    },
    [centers, rows, virtualizer],
  )

  return (
    <div role="list" aria-label="Books" onKeyDown={onKeyDown} style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
      {virtualizer.getVirtualItems().map((v) => (
        <div
          key={v.key}
          role="presentation"
          className="absolute top-0 left-0 flex w-full items-start"
          style={{ gap: GRID_GAP, transform: `translateY(${v.start - virtualizer.options.scrollMargin}px)`, height: metrics.rowHeight }}
        >
          {rows[v.index].map((book, col) => (
            <PosterCard
              key={book.id}
              book={book}
              width={metrics.cardWidth}
              active={book.id === activeId}
              selected={selectedIds.has(book.id)}
              selecting={selecting}
              tabbable={tabbableId ? book.id === tabbableId : v.index === 0 && col === 0}
              row={v.index}
              col={col}
              {...handlers}
            />
          ))}
        </div>
      ))}
    </div>
  )
}
