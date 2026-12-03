"use client"

import { ArrowDown, ArrowUp, Columns3, GripVertical, RotateCcw, X } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { columnByKey, type BookColumn } from "@/lib/book-columns"
import { cn } from "@/lib/utils"
import type { ColumnAction } from "./column-config"

interface ColumnPickerProps {
  columns: readonly string[]
  /** What this viewer may pick from (a visitor is not offered the owner's private columns). */
  offered: readonly BookColumn[]
  dispatch: (action: ColumnAction) => void
  /** Phones show the first few columns on each card instead of a table. */
  cards: boolean
}

function ShownRow({ column, index, count, dispatch, dragging, setDragging }: { column: BookColumn; index: number; count: number; dispatch: ColumnPickerProps["dispatch"]; dragging: string | null; setDragging: (key: string | null) => void }) {
  const iconButton = "flex size-8 items-center justify-center text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30 touch:size-11"
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move"
        e.dataTransfer.setData("text/plain", column.key)
        setDragging(column.key)
      }}
      onDragOver={(e) => dragging && e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (dragging && dragging !== column.key) dispatch({ type: "move", key: dragging, to: index })
        setDragging(null)
      }}
      onDragEnd={() => setDragging(null)}
      className={cn("flex items-center gap-1 border border-transparent pl-1 hover:border-border", dragging === column.key && "opacity-40")}
    >
      <GripVertical aria-hidden="true" className="size-4 shrink-0 cursor-grab text-muted-foreground/70" />
      <span className="min-w-0 flex-1 truncate text-sm">{column.label}</span>
      <button type="button" aria-label={`Move ${column.label} up`} disabled={index === 0} onClick={() => dispatch({ type: "nudge", key: column.key, dir: -1 })} className={iconButton}>
        <ArrowUp className="size-3.5" aria-hidden="true" />
      </button>
      <button type="button" aria-label={`Move ${column.label} down`} disabled={index === count - 1} onClick={() => dispatch({ type: "nudge", key: column.key, dir: 1 })} className={iconButton}>
        <ArrowDown className="size-3.5" aria-hidden="true" />
      </button>
      <button type="button" aria-label={`Hide ${column.label}`} disabled={count === 1} onClick={() => dispatch({ type: "toggle", key: column.key })} className={iconButton}>
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </li>
  )
}

function Available({ hidden, dispatch }: { hidden: BookColumn[]; dispatch: ColumnPickerProps["dispatch"] }) {
  const groups = [...new Set(hidden.map((c) => c.group))]
  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <fieldset key={group}>
          <legend className="eyebrow mb-1">{group}</legend>
          <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
            {hidden
              .filter((c) => c.group === group)
              .map((c) => (
                <label key={c.key} className="flex min-h-8 cursor-pointer items-center gap-2 text-sm touch:min-h-11">
                  <Checkbox checked={false} onCheckedChange={() => dispatch({ type: "toggle", key: c.key })} aria-label={`Show ${c.label}`} />
                  <span className="truncate">{c.label}</span>
                </label>
              ))}
          </div>
        </fieldset>
      ))}
    </div>
  )
}

/** Show, hide and reorder columns. Every column of a book is on offer; drag rows or use the arrows to reorder. */
export function ColumnPicker({ columns, offered, dispatch, cards }: ColumnPickerProps) {
  const [dragging, setDragging] = useState<string | null>(null)
  const shown = columns.flatMap((key) => columnByKey(key) ?? [])
  const hidden = offered.filter((c) => !columns.includes(c.key))
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" size="sm" />}>
        <Columns3 aria-hidden="true" />
        Columns
        <span className="numeric text-muted-foreground">{columns.length}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(24rem,calc(100vw-1.5rem))] gap-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-medium">Columns</h2>
          <Button variant="ghost" size="xs" onClick={() => dispatch({ type: "reset" })}>
            <RotateCcw aria-hidden="true" /> Reset
          </Button>
        </div>
        {cards && <p className="text-xs text-muted-foreground">On a phone each book is a card: title, author and the first three columns below.</p>}
        <div className="max-h-[min(60vh,30rem)] space-y-4 overflow-y-auto pr-1">
          <section aria-label="Shown columns">
            <h3 className="eyebrow mb-1">Shown, in order</h3>
            <ul className="space-y-px">
              {shown.map((c, i) => (
                <ShownRow key={c.key} column={c} index={i} count={shown.length} dispatch={dispatch} dragging={dragging} setDragging={setDragging} />
              ))}
            </ul>
          </section>
          {hidden.length > 0 && (
            <section aria-label="Available columns">
              <h3 className="eyebrow mb-2">Add a column</h3>
              <Available hidden={hidden} dispatch={dispatch} />
            </section>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
