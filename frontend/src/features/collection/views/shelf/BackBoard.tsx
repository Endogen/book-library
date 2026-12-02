import type { CSSProperties } from "react"
import type { BookSummary } from "@/lib/api/schemas"
import { hashString } from "@/lib/book-visuals"

const BLURB_LINES = 9

/** Line lengths (% of the blurb column), stable per book so a shelf never shimmers between renders. */
export function blurbWidths(id: string, count = BLURB_LINES): number[] {
  const seed = hashString(id)
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? 38 : 72 + ((seed >> (i * 3)) % 7) * 4))
}

/**
 * The outside of the back cover: cloth with a foil frame, a few lines of blurb and the barcode label by the spine.
 * Seen from the outside the spine is on the right, so the barcode sits at the right-hand end of the board.
 */
export function BackBoard({ book }: { book: Pick<BookSummary, "id"> }) {
  return (
    <>
      <i className="cx-back-frame" />
      <span className="cx-blurb" aria-hidden="true">
        {blurbWidths(book.id).map((w, i) => (
          <i key={i} style={{ width: `${w}%` } as CSSProperties} />
        ))}
      </span>
      <i className="cx-barcode" />
    </>
  )
}
