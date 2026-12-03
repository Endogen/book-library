import type { BookSummary } from "@/lib/api/schemas"

/** Which book the banner shows: the one under the pointer (or peeked on touch), else the first of the list. */
export function heroBook(books: readonly BookSummary[], hoveredId: string | null): BookSummary | undefined {
  return (hoveredId ? books.find((b) => b.id === hoveredId) : undefined) ?? books[0]
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i

/** A colour safe to put in a gradient: the spine colour when it is a plain hex, else a neutral brass. */
export function backdropColor(spine: string | null | undefined): string {
  return spine && HEX.test(spine.trim()) ? spine.trim() : "#8a6d2f"
}

const SENTENCE_END = /^(.{20,}?[.!?])(?:\s|$)/

/** One short sentence of a description for the banner: the first sentence, or the start cut at a word, never more than `max` characters. */
export function blurb(text: string | null | undefined, max = 200): string | null {
  const flat = text?.replace(/\s+/g, " ").trim()
  if (!flat) return null
  const first = SENTENCE_END.exec(flat)?.[1]
  if (first && first.length <= max) return first
  if (flat.length <= max) return flat
  const cut = flat.slice(0, max)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max / 2)).trimEnd()}…`
}
