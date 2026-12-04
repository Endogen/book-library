"use client"

import { memo, useMemo, type MouseEvent } from "react"
import type { Book, BookSummary } from "@/lib/api/schemas"
import { cn } from "@/lib/utils"
import { renderCell, type CellEnv } from "./cells"
import { specFor, type ListRow } from "./columns"
import { SELECT_WIDTH } from "./layout"

/** Horizontal padding of a cell (`px-3`, `px-2` for fixed-width columns), for the content width the cells lay out in. */
const PAD = 12
const PAD_FIXED = 8

export const pinClass = (last: boolean) => cn("sticky z-[2] bg-inherit", last && "group-data-[scrolled=true]/table:shadow-[6px_0_8px_-6px_rgb(0_0_0/0.3)]")

export interface RowCell {
  id: string
  width: number
}

interface TableRowProps {
  book: BookSummary
  /** The full record, once fetched (only when a detail-only column is shown). */
  detail: Book | undefined
  index: number
  offset: number
  height: number
  cells: RowCell[]
  /** Left offsets of the leading cells that stay put under horizontal scroll. */
  pinned: number[]
  selected: boolean
  selecting: boolean
  tabbable: boolean
  env: Pick<CellEnv, "locale" | "density">
  onActivate: (book: BookSummary, event: MouseEvent) => void
  onToggle: (book: BookSummary, range: boolean) => void
}

function SelectCell({ row, selected, onToggle }: { row: BookSummary; selected: boolean; onToggle: TableRowProps["onToggle"] }) {
  return (
    <div role="cell" aria-colindex={1} style={{ width: SELECT_WIDTH, flex: `0 0 ${SELECT_WIDTH}px`, left: 0 }} className={cn("sticky z-[2] flex items-center justify-center bg-inherit", selected && "shadow-[inset_3px_0_0_var(--primary)]")}>
      <button
        type="button"
        role="checkbox"
        aria-checked={selected}
        aria-label={`Select ${row.title}`}
        tabIndex={-1}
        onClick={(e) => {
          e.stopPropagation()
          onToggle(row, e.shiftKey)
        }}
        className="group/box flex size-11 items-center justify-center outline-none"
      >
        <span
          className={cn(
            "flex size-6 items-center justify-center border transition-opacity group-focus-visible/box:ring-2 group-focus-visible/box:ring-ring",
            selected ? "border-primary bg-primary text-primary-foreground" : "border-rule-strong bg-background text-transparent opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 group-data-[selecting=true]/row:opacity-100 touch:opacity-100",
          )}
        >
          <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
            <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.5" />
          </svg>
        </span>
      </button>
    </div>
  )
}

/** One virtualised ledger row. Zebra rules are opaque so the pinned cells can paint over scrolled content. */
function TableRowView({ book, detail, index, offset, height, cells, pinned, selected, selecting, tabbable, env, onActivate, onToggle }: TableRowProps) {
  const row: ListRow = useMemo(() => (detail ? { ...book, ...detail } : book), [book, detail])
  const activate = (event: MouseEvent) => onActivate(book, event)
  return (
    <div
      role="row"
      aria-rowindex={index + 2}
      aria-selected={selecting ? selected : undefined}
      data-list-row=""
      data-id={row.id}
      data-index={index}
      data-selecting={selecting}
      tabIndex={tabbable ? 0 : -1}
      onClick={activate}
      style={{ position: "absolute", top: 0, left: 0, width: "100%", height, transform: `translateY(${offset}px)` }}
      className={cn(
        "group/row flex cursor-pointer border-b border-rule/70 outline-none",
        // The focus ring is an overlay above the pinned cells (z-[2]); a box-shadow on the row would sit under them and show only in part.
        "after:pointer-events-none after:absolute after:inset-0 after:z-[3] focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset",
        selected
          ? "bg-[color-mix(in_srgb,var(--primary)_12%,var(--accent))]"
          : index % 2 === 1
            ? "bg-[color-mix(in_srgb,var(--muted)_55%,var(--card))] hover:bg-accent"
            : "bg-card hover:bg-accent",
      )}
    >
      <SelectCell row={row} selected={selected} onToggle={onToggle} />
      {cells.map((cell, i) => {
        const spec = specFor(cell.id)
        return (
          <div
            key={cell.id}
            role="cell"
            aria-colindex={i + 2}
            style={{ width: cell.width, flex: `0 0 ${cell.width}px`, ...(i < pinned.length ? { left: pinned[i] } : null) }}
            className={cn("flex items-center text-sm", spec.fixed ? "px-2" : "px-3", i < pinned.length && pinClass(i === pinned.length - 1))}
          >
            <div className={cn("min-w-0 max-w-full truncate", spec.right && "ml-auto text-right")}>
              {renderCell(cell.id, row, { ...env, loading: !detail, activate, width: cell.width - 2 * (spec.fixed ? PAD_FIXED : PAD) })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** Memoised: a scroll frame only renders the rows that just entered the window. */
export const TableRow = memo(TableRowView)
