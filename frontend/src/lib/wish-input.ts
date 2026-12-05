/**
 * A provider candidate (or the add wizard's per-field choice) as a wishlist item to create. Shared by the wishlist's own
 * add dialog and the add wizard's "Add to wishlist instead", so both send the same fields.
 */
import { BINDINGS, type Binding, type WishInput, type WishItem } from "@/lib/api/schemas"

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null)
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [])
const count = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : Number.NaN
  return Number.isInteger(n) && n >= 0 ? n : null
}
const money = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null)
const binding = (v: unknown): Binding | null => (BINDINGS.includes(v as Binding) ? (v as Binding) : null)
/** Providers send ISO 639-1 codes; anything else ("German") would be cut into a wrong code, so it is left out. */
const language = (v: unknown): string | null => {
  const code = text(v)?.toLowerCase() ?? null
  return code && /^[a-z]{2}$/.test(code) ? code : null
}
const currency = (v: unknown): string | null => {
  const code = text(v)?.toUpperCase() ?? null
  return code && /^[A-Z]{3}$/.test(code) ? code : null
}

/** Only fields a provider knows; nulls are left out so the server's defaults apply. */
export function wishFromCandidate(candidate: Record<string, unknown> & { title?: unknown }): WishInput {
  const price = money(candidate.list_price)
  const fields: WishInput = {
    title: text(candidate.title) ?? "Untitled",
    subtitle: text(candidate.subtitle),
    authors: list(candidate.authors),
    barcode: text(candidate.barcode),
    publisher: text(candidate.publisher),
    published_date: text(candidate.published_date),
    language: language(candidate.language),
    page_count: count(candidate.page_count),
    summary: text(candidate.summary),
    categories: list(candidate.categories),
    binding: binding(candidate.binding),
    metadata_source: text(candidate.provider),
    cover_url: text(candidate.cover_url),
    list_price: price,
    list_currency: price === null ? null : currency(candidate.currency),
  }
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && !(Array.isArray(v) && v.length === 0))) as WishInput
}

const WRITABLE: readonly (keyof WishInput)[] = [
  "title", "subtitle", "authors", "barcode", "isbn10", "publisher", "published_date", "language", "page_count", "summary", "series_name",
  "series_index", "categories", "binding", "cover_image_id", "metadata_source", "priority", "notes", "target_price", "target_currency",
  "list_price", "list_currency",
]

/** Everything the owner can write back of an item (undo of a removal re-creates it from this). */
export function wishInputOf(item: WishItem): WishInput {
  return Object.fromEntries(WRITABLE.map((key) => [key, item[key as keyof WishItem]])) as WishInput
}
