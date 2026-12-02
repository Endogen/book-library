"use client"

import { ArrowDown, ArrowLeftRight, ArrowUp, Copy, Ellipsis, GripVertical, MoveHorizontal, MoveVertical, Settings2, Trash2 } from "lucide-react"
import type { KeyboardEvent, PointerEvent } from "react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { Widget } from "@/lib/api/schemas/analytics"

/** Everything the per-widget edit controls can do; the edit page maps each onto an undoable edit. */
export interface WidgetEditActions {
  configure: (id: string) => void
  duplicate: (id: string) => void
  remove: (id: string) => void
  /** Earlier / later in reading order. */
  reorder: (id: string, direction: -1 | 1) => void
  /** Wider / narrower to the next width preset. */
  width: (id: string, direction: -1 | 1) => void
  /** Taller / shorter by one grid row. */
  height: (id: string, direction: -1 | 1) => void
  nudge: (id: string, dx: number, dy: number) => void
  grow: (id: string, dw: number, dh: number) => void
}

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

/** Arrow keys move the widget a cell; with Alt they resize it. */
export function handleKey(e: KeyboardEvent, id: string, actions: Pick<WidgetEditActions, "nudge" | "grow">): void {
  const delta = ARROWS[e.key]
  if (!delta) return
  e.preventDefault()
  if (e.altKey) actions.grow(id, ...delta)
  else actions.nudge(id, ...delta)
}

interface ChromeProps {
  widget: Widget
  actions: WidgetEditActions
  onDragStart: (e: PointerEvent<HTMLElement>) => void
}

/** Header controls of a widget in edit mode: drag handle (wide screens), configure, and the layout menu. */
export function EditChrome({ widget, actions, onDragStart }: ChromeProps) {
  const { id } = widget
  const name = widget.title || "widget"
  return (
    <>
      <button
        type="button"
        aria-label={`Move ${name}. Arrow keys move it, Alt with arrow keys resizes it.`}
        title="Drag to move; arrow keys also work"
        onPointerDown={onDragStart}
        onKeyDown={(e) => handleKey(e, id, actions)}
        className="hidden size-7 cursor-grab touch-none place-items-center text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing min-[1100px]:grid touch:size-11"
      >
        <GripVertical className="size-4" aria-hidden="true" />
      </button>
      <Button variant="ghost" size="icon-sm" aria-label={`Configure ${name}`} title="Configure" onClick={() => actions.configure(id)} className="hidden @xs:inline-flex touch:size-11">
        <Settings2 aria-hidden="true" />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${name}: layout and more`} className="touch:size-11" />}>
          <Ellipsis aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem className="@xs:hidden" onClick={() => actions.configure(id)}>
            <Settings2 aria-hidden="true" /> Configure…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => actions.reorder(id, -1)}>
            <ArrowUp aria-hidden="true" /> Move earlier
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => actions.reorder(id, 1)}>
            <ArrowDown aria-hidden="true" /> Move later
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => actions.width(id, 1)}>
            <MoveHorizontal aria-hidden="true" /> Wider
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => actions.width(id, -1)}>
            <ArrowLeftRight aria-hidden="true" /> Narrower
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => actions.height(id, 1)}>
            <MoveVertical aria-hidden="true" /> Taller
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => actions.height(id, -1)}>
            <MoveVertical aria-hidden="true" /> Shorter
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => actions.duplicate(id)}>
            <Copy aria-hidden="true" /> Duplicate
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={() => actions.remove(id)}>
            <Trash2 aria-hidden="true" /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
