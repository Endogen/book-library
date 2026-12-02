import { RatingStars } from "@/components/codex/RatingStars"
import { humanize } from "@/lib/filters/codec"
import { authorLine } from "../shared"
import type { ShelfItem } from "./pack"

const CARD_WIDTH = 228

/** Left edge (px) of the card above a book, kept inside the cabinet. */
export function peekLeft(item: Pick<ShelfItem, "x" | "width">, rowWidth: number, inset: number): number {
  const centred = item.x + item.width / 2 - CARD_WIDTH / 2
  return Math.max(inset + 4, Math.min(rowWidth - inset - CARD_WIDTH - 4, centred))
}

/** The title card that floats above a pulled-out book (hover, focus, or first tap). */
export function PeekCard({ item, rowWidth, inset, touch }: { item: ShelfItem; rowWidth: number; inset: number; touch: boolean }) {
  const { book } = item
  return (
    <div
      aria-hidden="true"
      className="cx-peek pointer-events-none absolute border border-rule-strong bg-popover px-3 py-2.5 text-popover-foreground shadow-float"
      style={{ left: peekLeft(item, rowWidth, inset), width: CARD_WIDTH, bottom: item.height + 24, zIndex: 6000 }}
    >
      <p className="font-display line-clamp-2 text-[0.9375rem] leading-snug font-medium">{book.title}</p>
      {book.authors.length > 0 && <p className="mt-0.5 truncate text-xs text-muted-foreground">{authorLine(book)}</p>}
      <div className="mt-2 flex items-center justify-between gap-2">
        <RatingStars value={book.rating} size={12} />
        {book.read_status && <span className="small-caps text-[0.6875rem] font-semibold text-brass-text">{humanize(book.read_status)}</span>}
      </div>
      {touch && <p className="mt-1.5 border-t border-rule pt-1.5 text-[0.6875rem] text-muted-foreground">Tap again to open</p>}
    </div>
  )
}
