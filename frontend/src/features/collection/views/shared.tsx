"use client"

import { Check } from "lucide-react"
import type { MouseEvent } from "react"
import type { BookSummary } from "@/lib/api/schemas"
import { cn } from "@/lib/utils"
import type { SelectionApi } from "../selection"

/**
 * One activation rule for every view: in selection mode (or with Ctrl/Cmd/Shift held)
 * a click selects; otherwise it opens the preview.
 */
export function activateBook(
  book: BookSummary,
  event: Pick<MouseEvent, "shiftKey" | "metaKey" | "ctrlKey">,
  selection: SelectionApi,
  onOpen: (book: BookSummary) => void,
) {
  const modifier = event.shiftKey || event.metaKey || event.ctrlKey
  if (selection.active || modifier) selection.toggle(book.id, { range: event.shiftKey })
  else onOpen(book)
}

/** Square tick box shown over a book when selecting. */
export function SelectMark({ selected, className }: { selected: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-selection-mark=""
      className={cn(
        "flex size-6 items-center justify-center border bg-background/90 shadow-paper transition-colors",
        selected ? "border-primary bg-primary text-primary-foreground" : "border-rule-strong text-transparent",
        className,
      )}
    >
      <Check className="size-4" strokeWidth={3} />
    </span>
  )
}

export function authorLine(book: Pick<BookSummary, "authors">): string {
  return book.authors.join(", ")
}

export function publishedYear(date: string | null): string {
  return date ? date.slice(0, 4) : "—"
}
