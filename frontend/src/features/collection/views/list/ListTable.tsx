"use client"

import { useWindowVirtualizer } from "@tanstack/react-virtual"
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type UIEvent } from "react"
import type { BookSummary } from "@/lib/api/schemas"
import type { Sort } from "@/lib/filters/codec"
import type { SelectionApi } from "../../selection"
import { activateBook } from "../shared"
import { useElementBox } from "../use-element-box"
import type { ColumnAction, ColumnConfig } from "./column-config"
import { needsDetail, specFor } from "./columns"
import { HeaderRow } from "./HeaderRow"
import { ROW_HEIGHT, SELECT_WIDTH, SITE_HEADER, HEADER_HEIGHT, fillWidths, pinnedLefts } from "./layout"
import { nextRow, rowKeyAction } from "./row-nav"
import { TableRow } from "./TableRow"
import { useListTable, type ResizePreview } from "./use-list-table"
import { useRowDetails } from "./use-row-details"

export interface ListTableProps {
  books: BookSummary[]
  onOpen: (book: BookSummary) => void
  selection: SelectionApi
  config: ColumnConfig
  dispatch: (action: ColumnAction) => void
  sort: Sort
  onSort: (sort: Sort) => void
  locale: string
}

/** Focuses a row that may not be mounted yet (the window virtualiser is still scrolling to it). */
function focusRowWhenMounted(id: string, attempts = 14) {
  const el = document.querySelector<HTMLElement>(`[data-list-row][data-id="${CSS.escape(id)}"]`)
  if (el) el.focus({ preventScroll: true })
  else if (attempts > 0) requestAnimationFrame(() => focusRowWhenMounted(id, attempts - 1))
}

function selectStateOf(selection: SelectionApi, loaded: number): "none" | "some" | "all" {
  if (selection.count === 0) return "none"
  return selection.count >= loaded ? "all" : "some"
}

/**
 * The body's own horizontal bar would sit under the very last row, out of sight on a long list. This one stays at the
 * bottom of the window while any of the table is on screen, and exists only when the columns really are wider than it.
 */
function SideScrollbar({ content, container }: { content: number; container: number }) {
  if (container <= 0 || content <= container) return null
  const follow = (e: UIEvent<HTMLDivElement>) => {
    const body = e.currentTarget.previousElementSibling
    if (body) body.scrollLeft = e.currentTarget.scrollLeft
  }
  return (
    <div data-list-scrollbar="" data-testid="list-scrollbar" aria-hidden="true" onScroll={follow} className="sticky bottom-0 z-20 overflow-x-auto overflow-y-hidden overscroll-x-contain border-t border-border bg-card">
      <div style={{ width: content, height: 1 }} />
    </div>
  )
}

/** The visible columns with their drawn widths: the stored ones, with those the owner has not sized giving way to fit the table. */
function useHeaders(table: ReturnType<typeof useListTable>, config: ColumnConfig, preview: ResizePreview | null, container: number) {
  const natural = useMemo(() => (table.getHeaderGroups()[0]?.headers ?? []).map((h) => ({ id: h.column.id, label: String(h.column.columnDef.header), width: h.getSize() })), [table, config, preview]) // eslint-disable-line react-hooks/exhaustive-deps -- table is a stable instance; config and preview drive its state
  const sized = useMemo(() => new Set(Object.keys(config.widths)), [config.widths])
  return useMemo(() => fillWidths(natural, container, specFor, sized, preview?.key), [natural, container, sized, preview?.key])
}

/**
 * The ledger: TanStack Table for columns, order, sizes and headings; react-virtual for the rows
 * (the page scrolls, so the window is the scroller). The body scrolls sideways when the columns are
 * wider than the screen; the heading mirrors it through `--scroll-x`, with the checkbox and first
 * column pinned in both.
 */
export function ListTable({ books, onOpen, selection, config, dispatch, sort, onSort, locale }: ListTableProps) {
  const [preview, setPreview] = useState<ResizePreview | null>(null)
  const [tabbableId, setTabbableId] = useState<string | null>(null)
  const { ref, box } = useElementBox()
  const table = useListTable(books, config, preview)
  const rows = table.getRowModel().rows
  const width = box?.width ?? 0
  const headers = useHeaders(table, config, preview, width)
  const contentWidth = SELECT_WIDTH + headers.reduce((sum, h) => sum + h.width, 0)
  const height = ROW_HEIGHT[config.density]
  const pinned = useMemo(() => pinnedLefts(headers.map((h) => ({ width: h.width, fixed: !!specFor(h.id).fixed })), width), [headers, width])

  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => height,
    getItemKey: (i) => rows[i].id,
    overscan: 6,
    scrollMargin: box?.top ?? 0,
  })
  useEffect(() => virtualizer.measure(), [height, virtualizer])
  const items = box ? virtualizer.getVirtualItems() : []

  const details = useRowDetails(
    items.map((v) => rows[v.index].id),
    needsDetail(config.columns),
  )

  const env = useMemo(() => ({ locale, density: config.density }), [locale, config.density])

  const onScroll = useCallback((e: UIEvent<HTMLDivElement>) => {
    const root = e.currentTarget.closest<HTMLElement>("[data-list-table]")
    if (!root) return
    const left = e.currentTarget.scrollLeft
    root.style.setProperty("--scroll-x", String(left))
    root.dataset.scrolled = String(left > 0)
    const bar = root.querySelector<HTMLElement>("[data-list-scrollbar]")
    if (bar) bar.scrollLeft = left
  }, [])

  const moveTo = (to: number) => {
    setTabbableId(rows[to].id)
    virtualizer.scrollToIndex(to, { align: "auto" })
    focusRowWhenMounted(rows[to].id)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const rowEl = (e.target as Element).closest<HTMLElement>("[data-list-row]")
    if (!rowEl) return
    const index = Number(rowEl.dataset.index)
    const action = rowKeyAction(e, e.target === rowEl)
    if (action === "select-all") selection.selectAll()
    else if (action === "move") moveTo(nextRow(e.key, index, rows.length, Math.floor(window.innerHeight / height)))
    else if (action === "toggle") selection.toggle(rows[index].id, { range: e.shiftKey })
    else if (action === "open") activateBook(rows[index].original, e, selection, onOpen)
    if (action) e.preventDefault()
  }

  const onActivate = useCallback((book: BookSummary, e: Parameters<typeof activateBook>[1]) => activateBook(book, e, selection, onOpen), [onOpen, selection])
  const onToggle = useCallback((book: BookSummary, range: boolean) => selection.toggle(book.id, { range }), [selection])
  const tabbable = tabbableId && rows.some((r) => r.id === tabbableId) ? tabbableId : rows[0]?.id

  return (
    <div data-list-table="" role="table" aria-label="Books" aria-rowcount={rows.length + 1} aria-colcount={headers.length + 1} className="group/table border border-border bg-card shadow-paper">
      <div role="rowgroup" className="sticky z-20 overflow-hidden border-b-[3px] border-double border-rule-strong bg-card" style={{ top: SITE_HEADER, height: HEADER_HEIGHT + 3 }}>
        <HeaderRow
          headers={headers}
          pinned={pinned.length}
          sort={sort}
          onSort={onSort}
          dispatch={dispatch}
          onPreview={setPreview}
          selectState={selectStateOf(selection, books.length)}
          onToggleAll={() => (selection.count >= books.length ? selection.clear() : selection.selectAll())}
        />
      </div>
      <div ref={ref} role="rowgroup" onScroll={onScroll} onKeyDown={onKeyDown} className="overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div style={{ height: virtualizer.getTotalSize(), minWidth: contentWidth, position: "relative" }}>
          {items.map((v) => {
            const book = rows[v.index].original
            return (
              <TableRow
                key={book.id}
                book={book}
                detail={details.get(book.id)}
                index={v.index}
                offset={v.start - virtualizer.options.scrollMargin}
                height={height}
                cells={headers}
                pinned={pinned}
                selected={selection.isSelected(book.id)}
                selecting={selection.active}
                tabbable={book.id === tabbable}
                env={env}
                onActivate={onActivate}
                onToggle={onToggle}
              />
            )
          })}
        </div>
      </div>
      <SideScrollbar content={contentWidth} container={width} />
    </div>
  )
}
