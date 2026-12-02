"use client"

import { ArrowDown, ArrowUp, Check, Minus } from "lucide-react"
import { useState, type DragEvent, type KeyboardEvent, type PointerEvent } from "react"
import type { Sort } from "@/lib/filters/codec"
import { cn } from "@/lib/utils"
import { clampWidth, type ColumnAction } from "./column-config"
import { specFor } from "./columns"
import { HEADER_HEIGHT, SELECT_WIDTH } from "./layout"
import { directionFor, nextSort, type Direction } from "./sort"
import type { ResizePreview } from "./use-list-table"

export interface HeaderCellData {
  id: string
  label: string
  width: number
}

interface HeaderRowProps {
  headers: HeaderCellData[]
  sort: Sort
  onSort: (sort: Sort) => void
  dispatch: (action: ColumnAction) => void
  onPreview: (preview: ResizePreview | null) => void
  /** How many leading columns are pinned. */
  pinned: number
  selectState: "none" | "some" | "all"
  onToggleAll: () => void
}

/**
 * The heading row is translated by the body's horizontal scroll, so its pinned cells (the checkbox and
 * the first data column) cancel that translation instead of using `position: sticky`.
 */
const PINNED = "relative z-[2] bg-inherit"

function ResizeHandle({ column, onPreview, dispatch }: { column: HeaderCellData; onPreview: HeaderRowProps["onPreview"]; dispatch: HeaderRowProps["dispatch"] }) {
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const start = column.width
    const width = (clientX: number) => clampWidth(column.id, start + clientX - startX)
    const move = (ev: globalThis.PointerEvent) => onPreview({ key: column.id, width: width(ev.clientX) })
    const finish = (ev: globalThis.PointerEvent) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", finish)
      window.removeEventListener("pointercancel", finish)
      dispatch({ type: "resize", key: column.id, width: width(ev.clientX) })
      onPreview(null)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", finish)
    window.addEventListener("pointercancel", finish)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0
    if (!dir) return
    e.preventDefault()
    dispatch({ type: "resize", key: column.id, width: column.width + dir * (e.shiftKey ? 40 : 10) })
  }
  const spec = specFor(column.id)
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${column.label}`}
      aria-valuenow={column.width}
      aria-valuemin={spec.min}
      tabIndex={0}
      draggable={false}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={() => dispatch({ type: "resize", key: column.id, width: spec.width })}
      className="group/resize absolute inset-y-0 -right-1.5 z-10 flex w-3 cursor-col-resize touch-none items-center justify-center outline-none touch:w-6 touch:-right-3"
    >
      <span className="h-5 w-px bg-rule-strong transition-colors group-hover/resize:h-full group-hover/resize:bg-ring group-focus-visible/resize:h-full group-focus-visible/resize:bg-ring" />
    </div>
  )
}

function SortGlyph({ sort, column }: { sort: Sort; column: string }) {
  const key = specFor(column).sort
  const direction = key ? directionFor(sort, key) : null
  if (!direction) return null
  const Icon = direction === "asc" ? ArrowUp : ArrowDown
  return <Icon aria-hidden="true" className="size-3.5 shrink-0 text-brass-text" />
}

interface DragState {
  dragging: string | null
  over: string | null
  setDragging: (key: string | null) => void
  setOver: (key: string | null) => void
}

/** HTML5 drag handlers that move `column` to wherever another heading is dropped on it. */
function dragHandlers(column: string, columns: readonly string[], state: DragState, dispatch: HeaderRowProps["dispatch"]) {
  const end = () => {
    state.setDragging(null)
    state.setOver(null)
  }
  return {
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.effectAllowed = "move"
      e.dataTransfer.setData("text/plain", column)
      state.setDragging(column)
    },
    onDragOver: (e: DragEvent) => {
      if (!state.dragging) return
      e.preventDefault()
      state.setOver(column)
    },
    onDragEnd: end,
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      const from = state.dragging
      end()
      if (from && from !== column) dispatch({ type: "move", key: from, to: columns.indexOf(column) })
    },
  }
}

interface HeaderCellProps extends Omit<HeaderRowProps, "headers" | "selectState" | "onToggleAll" | "pinned"> {
  column: HeaderCellData
  index: number
  sticky: boolean
  last: boolean
  drag: DragState
  columns: readonly string[]
}

const ariaSort = (direction: Direction | null, sortable: boolean) =>
  direction === "asc" ? "ascending" : direction === "desc" ? "descending" : sortable ? "none" : undefined

function headerCellClass(id: string, sticky: boolean, last: boolean, drag: DragState): string {
  return cn(
    "relative flex h-full items-center px-3 select-none",
    sticky && cn(PINNED, last && "group-data-[scrolled=true]/table:shadow-[6px_0_8px_-6px_rgb(0_0_0/0.3)]"),
    specFor(id).right && "justify-end",
    drag.dragging === id && "opacity-40",
    drag.over === id && drag.dragging !== id && "shadow-[inset_2px_0_0_var(--brass)]",
  )
}

function HeaderCell({ column, index, sticky, last, sort, onSort, dispatch, onPreview, drag, columns }: HeaderCellProps) {
  const spec = specFor(column.id)
  const key = spec.sort
  const direction = key ? directionFor(sort, key) : null
  const label = <span className="truncate">{column.label}</span>
  const onKeyDown = (e: KeyboardEvent) => {
    if (!e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return
    e.preventDefault()
    dispatch({ type: "nudge", key: column.id, dir: e.key === "ArrowLeft" ? -1 : 1 })
  }

  return (
    <div
      role="columnheader"
      aria-colindex={index + 2}
      aria-sort={ariaSort(direction, !!key)}
      {...dragHandlers(column.id, columns, drag, dispatch)}
      style={{ width: column.width, flex: `0 0 ${column.width}px`, ...(sticky ? { transform: "translateX(calc(var(--scroll-x, 0) * 1px))" } : null) }}
      className={headerCellClass(column.id, sticky, last, drag)}
    >
      {key ? (
        <button
          type="button"
          onClick={() => onSort(nextSort(sort, key, !!spec.descFirst))}
          onKeyDown={onKeyDown}
          title={`Sort by ${column.label}`}
          className={cn("flex min-h-8 min-w-0 items-center gap-1 uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11", direction && "text-foreground")}
        >
          {label}
          <SortGlyph sort={sort} column={column.id} />
        </button>
      ) : (
        <span tabIndex={0} onKeyDown={onKeyDown} className="flex min-h-8 min-w-0 items-center uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {label}
        </span>
      )}
      {!spec.fixed && <ResizeHandle column={column} onPreview={onPreview} dispatch={dispatch} />}
    </div>
  )
}

function SelectAll({ state, onToggle }: { state: HeaderRowProps["selectState"]; onToggle: () => void }) {
  return (
    <div
      role="columnheader"
      aria-colindex={1}
      style={{ width: SELECT_WIDTH, flex: `0 0 ${SELECT_WIDTH}px`, transform: "translateX(calc(var(--scroll-x, 0) * 1px))" }}
      className={cn(PINNED, "flex h-full items-center justify-center")}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={state === "all" ? true : state === "some" ? "mixed" : false}
        aria-label="Select all loaded books"
        onClick={onToggle}
        className={cn(
          "flex size-6 items-center justify-center border outline-none focus-visible:ring-2 focus-visible:ring-ring touch:size-8",
          state === "none" ? "border-rule-strong bg-background text-transparent" : "border-primary bg-primary text-primary-foreground",
        )}
      >
        {state === "some" ? <Minus className="size-4" strokeWidth={3} aria-hidden="true" /> : <Check className="size-4" strokeWidth={3} aria-hidden="true" />}
      </button>
    </div>
  )
}

/** The ledger's column headings: sortable, reorderable by drag (or Alt+arrows), resizable by handle (or arrow keys). */
export function HeaderRow({ headers, selectState, onToggleAll, pinned, ...rest }: HeaderRowProps) {
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const drag: DragState = { dragging, over, setDragging, setOver }
  const columns = headers.map((h) => h.id)
  return (
    <div
      role="row"
      aria-rowindex={1}
      className="flex bg-card text-[0.6875rem] font-semibold tracking-[0.14em] text-muted-foreground"
      style={{ height: HEADER_HEIGHT, transform: "translateX(calc(var(--scroll-x, 0) * -1px))", width: "max-content", minWidth: "100%" }}
    >
      <SelectAll state={selectState} onToggle={onToggleAll} />
      {headers.map((column, index) => (
        <HeaderCell key={column.id} column={column} index={index} sticky={index < pinned} last={index === pinned - 1} drag={drag} columns={columns} {...rest} />
      ))}
      <div aria-hidden="true" className="flex-1" />
    </div>
  )
}
