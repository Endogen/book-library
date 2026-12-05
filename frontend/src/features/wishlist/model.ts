/** Pure wishlist rules: ordering, filtering, what a price means against the owner's target, the ledger totals. */
import { WISH_PRIORITIES, type WishItem, type WishPriority } from "@/lib/api/schemas"

export const PRIORITY_LABELS: Record<WishPriority, string> = { high: "High", medium: "Medium", low: "Low" }
export const PRIORITY_HINTS: Record<WishPriority, string> = { high: "Buy when you see it", medium: "Wanted", low: "Someday" }

export const SORTS = ["priority", "added", "title", "price"] as const
export type WishSort = (typeof SORTS)[number]
export const SORT_LABELS: Record<WishSort, string> = { priority: "Priority", added: "Recently added", title: "Title", price: "Price, lowest first" }

export interface Money {
  amount: number
  currency: string | null
}

/** The price to show: today's quote when there is one, else the list price remembered from the lookup. */
export function bestPrice(item: WishItem): (Money & { kind: "live" | "list" }) | null {
  if (item.live_price !== null) return { amount: item.live_price, currency: item.live_currency, kind: "live" }
  if (item.list_price !== null) return { amount: item.list_price, currency: item.list_currency, kind: "list" }
  return null
}

export type PriceVerdict = { kind: "at_target" } | { kind: "over_target"; over: number } | { kind: "sold_out" } | { kind: "unpriced" } | { kind: "priced" }

/** What the best price says against the owner's "I'd pay up to" (prices in different currencies are never compared). */
export function priceVerdict(item: WishItem): PriceVerdict {
  const best = bestPrice(item)
  if (item.live_availability === "out_of_stock" && item.live_price === null) return { kind: "sold_out" }
  if (!best) return { kind: "unpriced" }
  if (item.target_price === null) return { kind: "priced" }
  if (best.currency && item.target_currency && best.currency !== item.target_currency) return { kind: "priced" }
  const over = Math.round((best.amount - item.target_price) * 100) / 100
  return over <= 0 ? { kind: "at_target" } : { kind: "over_target", over }
}

const RANK: Record<WishPriority, number> = { high: 0, medium: 1, low: 2 }
const newestFirst = (a: WishItem, b: WishItem) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""))
const priceOf = (item: WishItem) => bestPrice(item)?.amount ?? Number.POSITIVE_INFINITY

const COMPARE: Record<WishSort, (a: WishItem, b: WishItem) => number> = {
  priority: (a, b) => RANK[a.priority] - RANK[b.priority] || newestFirst(a, b),
  added: newestFirst,
  title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) || newestFirst(a, b),
  price: (a, b) => priceOf(a) - priceOf(b) || RANK[a.priority] - RANK[b.priority] || newestFirst(a, b),
}

export function sortWishes(items: readonly WishItem[], sort: WishSort): WishItem[] {
  return [...items].sort(COMPARE[sort])
}

/** Letters Unicode does not decompose into a base letter and a mark ("Stanisław" is typed "Stanislaw"). */
const PLAIN: Record<string, string> = { ł: "l", ø: "o", đ: "d", ß: "ss", æ: "ae", œ: "oe", ı: "i" }
const fold = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[łøđßæœı]/g, (ch) => PLAIN[ch])

export interface WishFilter {
  priority: WishPriority | null
  q: string
}

/** Every word of `q` must appear in the title, subtitle, authors, publisher, note or ISBN. */
export function filterWishes(items: readonly WishItem[], filter: WishFilter): WishItem[] {
  const words = fold(filter.q).split(/\s+/).filter(Boolean)
  return items.filter((item) => {
    if (filter.priority && item.priority !== filter.priority) return false
    const hay = fold([item.title, item.subtitle, ...item.authors, item.publisher, item.notes, item.barcode].filter(Boolean).join(" "))
    return words.every((w) => hay.includes(w))
  })
}

export interface WishSummary {
  count: number
  byPriority: Record<WishPriority, number>
  /** Wished books whose best price is at or under the owner's price. */
  atTarget: number
  /** Wished books the collection has meanwhile. */
  owned: number
  /** Sum of the best known prices, one entry per currency (never converted). */
  totals: Money[]
  priced: number
}

export function summarize(items: readonly WishItem[]): WishSummary {
  const byPriority = Object.fromEntries(WISH_PRIORITIES.map((p) => [p, 0])) as Record<WishPriority, number>
  const totals = new Map<string, number>()
  let priced = 0
  for (const item of items) {
    byPriority[item.priority] += 1
    const best = bestPrice(item)
    if (!best) continue
    priced += 1
    const key = best.currency ?? ""
    totals.set(key, (totals.get(key) ?? 0) + best.amount)
  }
  return {
    count: items.length,
    byPriority,
    atTarget: items.filter((i) => priceVerdict(i).kind === "at_target").length,
    owned: items.filter((i) => i.owned_book_id !== null).length,
    totals: [...totals].map(([currency, amount]) => ({ currency: currency || null, amount: Math.round(amount * 100) / 100 })).sort((a, b) => b.amount - a.amount),
    priced,
  }
}

/** Today in the owner's time zone, as the backend's `buy_date` wants it. */
export function todayIso(now = new Date()): string {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}

export interface PurchaseDraft {
  price: string
  currency: string
  date: string
  shop: string
}

/** "Bought it" starts from what the book costs today (or its list price), in that price's currency. */
export function purchaseDraft(item: WishItem, siteCurrency: string, today = todayIso()): PurchaseDraft {
  const best = bestPrice(item)
  return { price: best ? best.amount.toFixed(2) : "", currency: best?.currency ?? siteCurrency, date: today, shop: "" }
}

/** A typed price ("12,50", " 9.5 ") as a number, `null` when empty, `NaN` when it is not a price. */
export function parsePrice(text: string): number | null {
  const cleaned = text.trim().replace(",", ".")
  if (cleaned === "") return null
  const value = Number(cleaned)
  return Number.isFinite(value) && value >= 0 && /^\d+(\.\d{1,2})?$/.test(cleaned) ? value : Number.NaN
}

/** Authors typed as "A, B; C" (a comma inside one name is rare on a wishlist). */
export function parseAuthors(text: string): string[] {
  return text
    .split(/[;,]/)
    .map((a) => a.trim())
    .filter(Boolean)
}

/** The wish-specific form state (priority, "I'd pay up to", note). */
export interface WishTerms {
  priority: WishPriority
  target: string
  currency: string
  notes: string
}

export function termsOf(item: Pick<WishItem, "priority" | "target_price" | "target_currency" | "notes"> | null, siteCurrency: string): WishTerms {
  return { priority: item?.priority ?? "medium", target: item?.target_price != null ? item.target_price.toFixed(2) : "", currency: item?.target_currency ?? siteCurrency, notes: item?.notes ?? "" }
}

/** Terms as API fields; `null` when the typed price is not a price (the form shows why). */
export function termsFields(terms: WishTerms): Pick<WishItem, "priority" | "target_price" | "target_currency" | "notes"> | null {
  const target = parsePrice(terms.target)
  if (Number.isNaN(target)) return null
  return { priority: terms.priority, target_price: target, target_currency: target === null ? null : terms.currency, notes: terms.notes.trim() || null }
}
