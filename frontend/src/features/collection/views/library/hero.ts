import { formatDimensions, type LengthUnit } from "@/lib/dimensions"
import { humanize } from "@/lib/filters/codec"
import { formatCurrency } from "@/lib/format"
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

export interface HeroFact {
  label: string
  value: string
}

export interface HeroFacts {
  /** "The Hobbit series · No. 2", when the book belongs to one. */
  series: string | null
  /** Signed, First edition. */
  flags: string[]
  /** The first few categories. */
  categories: string[]
  /** The printed details and the owner's own, as label/value pairs; only what is known. */
  ledger: HeroFact[]
}

const MAX_CATEGORIES = 3

const year = (date: string | null) => /^\d{4}/.exec(date ?? "")?.[0] ?? null

const hasSize = (book: BookSummary) => [book.dimensions?.height_mm, book.dimensions?.width_mm, book.dimensions?.thickness_mm].some((mm) => mm != null)

function priceFact(label: string, value: number | null, currency: string | null, locale: string): HeroFact | null {
  return value === null ? null : { label, value: formatCurrency(value, currency, locale) }
}

const fact = (label: string, value: string | null): HeroFact | null => (value ? { label, value } : null)

const seriesLine = (book: BookSummary) => (book.series_name ? `${book.series_name}${book.series_index !== null ? ` · No. ${book.series_index}` : ""}` : null)

function ledgerOf(book: BookSummary, unit: LengthUnit, locale: string): HeroFact[] {
  const entries = [
    fact("Published", year(book.published_date)),
    fact("Publisher", book.publisher),
    fact("Language", book.language?.toUpperCase() ?? null),
    fact("Binding", book.binding ? humanize(book.binding) : null),
    fact("Size", hasSize(book) ? formatDimensions(book.dimensions, unit) : null),
    fact("Condition", book.condition ? humanize(book.condition) : null),
    priceFact("Paid", book.buy_price, book.buy_currency, locale),
    priceFact("Worth now", book.live_price, book.live_currency, locale),
  ]
  return entries.filter((e): e is HeroFact => e !== null)
}

/** What the banner can say about a book without asking the server for more: everything the list row already carries. */
export function heroFacts(book: BookSummary, unit: LengthUnit, locale: string): HeroFacts {
  return {
    series: seriesLine(book),
    flags: [book.is_signed ? "Signed" : null, book.is_first_edition ? "First edition" : null].filter((f): f is string => f !== null),
    categories: book.categories.slice(0, MAX_CATEGORIES),
    ledger: ledgerOf(book, unit, locale),
  }
}
