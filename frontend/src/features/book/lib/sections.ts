/**
 * The detail page orders its sections by relevance for THIS book, not by a fixed template:
 * what is populated stays, what is not disappears (owners keep an "add" affordance).
 */
import { isReadableKind } from "@/lib/readable-kinds"
import type { Book } from "@/lib/api/schemas"

export type SectionId = "about" | "facts" | "reading" | "quotes" | "collector" | "lending" | "market" | "files" | "related"

export interface SectionContext {
  authenticated: boolean
  /** Whether the collection offers related books (loaded lazily by the page). */
  hasRelated: boolean
}

export const SECTION_LABEL: Record<SectionId, string> = {
  about: "About",
  facts: "Facts",
  reading: "Reading",
  quotes: "Quotes",
  collector: "Collector’s notes",
  lending: "Lending",
  market: "Live market",
  files: "Digital copies",
  related: "Related",
}

const present = (v: unknown) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0)

export function hasAbout(b: Book): boolean {
  return [b.summary, b.series_name, b.publisher, b.edition, b.language, b.binding, ...Object.values(b.dimensions ?? {})].some(present)
}

export function hasFacts(b: Book): boolean {
  return [b.barcode, b.isbn10, b.page_count, b.published_date, b.rarity, b.rating].some(present)
}

export function isCollectorMeaningful(b: Book): boolean {
  const flags = b.is_signed || b.is_first_edition
  // Reading and lending have sections of their own.
  const fields = [b.condition, b.tags, b.categories, b.buy_price, b.buy_date, b.bought_at, b.location, b.notes]
  return flags || fields.some(present)
}

export function hasMarketData(b: Book): boolean {
  return b.live_price !== null || b.price_history.length > 0
}

export const isReadable = (b: Book) => b.files.some((f) => isReadableKind(f.kind))

const RARE = new Set(["rare", "very_rare", "legendary"])
export const isCollectible = (b: Book) => (b.rarity !== null && RARE.has(b.rarity)) || b.is_signed || b.is_first_edition

const BASE: Record<SectionId, number> = { about: 100, facts: 80, reading: 75, quotes: 72, collector: 70, lending: 65, market: 60, files: 50, related: 10 }

/**
 * What lifts a section for this book. A book being read, or lent out right now, puts that first after About: it is what
 * the owner comes to update.
 */
const BOOST: Partial<Record<SectionId, (b: Book) => number>> = {
  files: (b) => (isReadable(b) ? (b.binding === "ebook" ? 60 : 35) : 0),
  collector: (b) => (isCollectible(b) ? 20 : 0),
  market: (b) => (isCollectible(b) && hasMarketData(b) ? 25 : 0),
  reading: (b) => (b.read_status === "reading" ? 25 : 0),
  lending: (b) => (b.lent_to ? 30 : 0),
  quotes: (b) => (b.quotes.length ? 10 : 0),
}

const score = (id: SectionId, b: Book): number => BASE[id] + (BOOST[id]?.(b) ?? 0)

/** Whether a section has something to show; owners also get the ones where they can add something. */
const HAS_CONTENT: Record<SectionId, (b: Book, ctx: SectionContext) => boolean> = {
  about: hasAbout,
  facts: hasFacts,
  reading: (b) => b.readings.length > 0,
  quotes: (b) => b.quotes.length > 0,
  lending: () => false,
  collector: isCollectorMeaningful,
  market: hasMarketData,
  files: (b) => b.files.length > 0,
  related: (_b, ctx) => ctx.hasRelated,
}
const OWNER_ADDS = new Set<SectionId>(["reading", "quotes", "lending", "collector", "market", "files"])

const included = (id: SectionId, b: Book, ctx: SectionContext): boolean => HAS_CONTENT[id](b, ctx) || (ctx.authenticated && OWNER_ADDS.has(id))

export function planSections(book: Book, ctx: SectionContext): SectionId[] {
  const ids = Object.keys(BASE) as SectionId[]
  return ids
    .filter((id) => included(id, book, ctx))
    .sort((a, b) => score(b, book) - score(a, book) || BASE[b] - BASE[a])
}
