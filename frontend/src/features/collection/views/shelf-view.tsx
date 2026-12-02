"use client"

import { useWindowVirtualizer } from "@tanstack/react-virtual"
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { useLocalSetting } from "@/hooks/use-local-setting"
import { GroupControl, OptionsBar } from "./choice-control"
import { GROUP_MODES, groupBooks, type GroupMode } from "./grouping"
import { NAV_KEYS, moveFocus } from "./roving"
import { useElementBox } from "./use-element-box"
import { ShelfRowView } from "./shelf/ShelfRowView"
import { ShelfSkeleton } from "./shelf/ShelfSkeleton"
import { packShelves, rowHeight, scaleForWidth } from "./shelf/pack"
import { useShelfInteraction } from "./shelf/use-shelf-interaction"
import type { CollectionViewProps } from "./types"
import "./shelf/shelf.css"

const SHELF_GROUPS: readonly GroupMode[] = GROUP_MODES

/** Focuses a book that may not be mounted yet (the virtualiser is still scrolling to its shelf). */
function focusBookWhenMounted(id: string, attempts = 12) {
  const el = document.querySelector<HTMLElement>(`[data-shelf-book][data-id="${CSS.escape(id)}"]`)
  if (el) el.focus({ preventScroll: true })
  else if (attempts > 0) requestAnimationFrame(() => focusBookWhenMounted(id, attempts - 1))
}

export { ShelfSkeleton } from "./shelf/ShelfSkeleton"

/**
 * Books on a bookcase, spines out. Rows are packed from the container width, virtualised,
 * and every book is a real button with a roving tabindex (arrow keys walk the shelves).
 */
export function ShelfView({ books, onOpen, selection, loading }: CollectionViewProps) {
  const { ref, box } = useElementBox()
  const [group, setGroup] = useLocalSetting<GroupMode>("codex.shelf.group", "none", SHELF_GROUPS)
  const [tabbableId, setTabbableId] = useState<string | null>(null)
  const { active, handlers, trackPointer } = useShelfInteraction(onOpen, selection)

  const groups = useMemo(() => groupBooks(books, group), [books, group])
  const rows = useMemo(() => (box ? packShelves(groups, { width: box.width, scale: scaleForWidth(box.width) }) : []), [groups, box])
  const centers = useMemo(() => rows.map((r) => r.items.map((i) => i.x + i.width / 2)), [rows])

  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: (i) => rowHeight(rows[i]),
    getItemKey: (i) => rows[i].key,
    overscan: 1,
    scrollMargin: box?.top ?? 0,
  })
  // Row heights change with the container width: re-measure.
  useEffect(() => virtualizer.measure(), [rows, virtualizer])

  const tabbableRef = useRef(tabbableId)
  useEffect(() => {
    tabbableRef.current = tabbableId
  })
  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const target = (e.target as Element).closest<HTMLElement>("[data-shelf-book]")
      if (!target || !NAV_KEYS.has(e.key)) return
      const at = { row: Number(target.dataset.row), col: Number(target.dataset.col) }
      const next = moveFocus(e.key, at, centers, e.ctrlKey || e.metaKey)
      e.preventDefault()
      if (!next) return
      const id = rows[next.row].items[next.col].book.id
      setTabbableId(id)
      virtualizer.scrollToIndex(next.row, { align: "auto" })
      focusBookWhenMounted(id)
    },
    [centers, rows, virtualizer],
  )

  if (loading && books.length === 0) return <ShelfSkeleton />
  const selectedIds = selection.selected
  return (
    <div>
      <OptionsBar>
        <GroupControl value={group} onChange={setGroup} label="Shelve by" />
      </OptionsBar>
      <div ref={ref} onKeyDown={onKeyDown} onPointerDownCapture={trackPointer} role="group" aria-label="Bookshelves" className="cx-shelf">
        {!box ? (
          <ShelfSkeleton shelves={2} bare />
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {virtualizer.getVirtualItems().map((v) => (
              <div key={v.key} style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${v.start - virtualizer.options.scrollMargin}px)` }}>
                <ShelfRowView
                  row={rows[v.index]}
                  rowIndex={v.index}
                  width={box.width}
                  activeId={active?.id ?? null}
                  touch={!!active?.touch}
                  selectedIds={selectedIds}
                  selecting={selection.active}
                  tabbableId={tabbableId}
                  {...handlers}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
