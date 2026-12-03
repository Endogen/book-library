/**
 * The detail page orders its sections by relevance for THIS book, not by a fixed template:
 * what is populated stays, what is not disappears (owners keep an "add" affordance).
 */
import { isReadableKind } from "@/features/reader/sources/open"
import type { Book } from "@/lib/api/schemas"

export type SectionId = "about" | "facts" | "collector" | "market" | "files" | "related"

export interface SectionContext {
  authenticated: boolean
  /** Whether the collection offers related books (loaded lazily by the page). */
  hasRelated: boolean
}

export const SECTION_LABEL: Record<SectionId, string> = {
  about: "About",
  facts: "Facts",
  collector: "Collector’s notes",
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
  const fields = [b.condition, b.tags, b.categories, b.buy_price, b.buy_date, b.bought_at, b.location, b.lent_to, b.started_date, b.read_date, b.notes]
  const reading = b.read_status !== null && b.read_status !== "unread"
  return flags || reading || fields.some(present)
}

export function hasMarketData(b: Book): boolean {
  return b.live_price !== null || b.price_history.length > 0
}

export const isReadable = (b: Book) => b.files.some((f) => isReadableKind(f.kind))

const RARE = new Set(["rare", "very_rare", "legendary"])
export const isCollectible = (b: Book) => (b.rarity !== null && RARE.has(b.rarity)) || b.is_signed || b.is_first_edition

const BASE: Record<SectionId, number> = { about: 100, facts: 80, collector: 70, market: 60, files: 50, related: 10 }

function score(id: SectionId, b: Book): number {
  const base = BASE[id]
  if (id === "files" && isReadable(b)) return base + (b.binding === "ebook" ? 60 : 35)
  if (id === "collector" && isCollectible(b)) return base + 20
  if (id === "market" && isCollectible(b) && hasMarketData(b)) return base + 25
  return base
}

function included(id: SectionId, b: Book, ctx: SectionContext): boolean {
  switch (id) {
    case "about":
      return hasAbout(b)
    case "facts":
      return hasFacts(b)
    case "collector":
      return isCollectorMeaningful(b) || ctx.authenticated
    case "market":
      return hasMarketData(b) || ctx.authenticated
    case "files":
      return b.files.length > 0 || ctx.authenticated
    case "related":
      return ctx.hasRelated
  }
}

export function planSections(book: Book, ctx: SectionContext): SectionId[] {
  const ids = Object.keys(BASE) as SectionId[]
  return ids
    .filter((id) => included(id, book, ctx))
    .sort((a, b) => score(b, book) - score(a, book) || BASE[b] - BASE[a])
}
