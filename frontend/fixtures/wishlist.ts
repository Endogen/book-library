/**
 * Mock of the wishlist routes (`backend/src/booklib/api/wishlist.py`), with the backend's rules: owner only (401),
 * most wanted first, a barcode is wished once and never while owned (409 `already_owned` / `already_wished`),
 * "the same book" without a barcode = same normalised title and first author, "bought" creates the book through the
 * collection's own create route (so its validation and duplicate check apply) and drops the item.
 */
import type { WishItem } from "../src/lib/api/schemas"
import { ean13CheckDigit } from "../src/lib/isbn.ts"
import type { MockRequest, MockResponse } from "./mock-api.ts"

const code13 = (body12: string) => body12 + ean13CheckDigit(body12)

interface OwnedBook {
  id: string
  title: string
  authors: string[]
  barcode: string | null
}

interface WishlistDeps {
  json: (data: unknown, status?: number) => MockResponse
  fail: (status: number, code: string, message: string, details?: unknown) => MockResponse
  needAuth: (req: MockRequest) => MockResponse | null
  books: () => OwnedBook[]
  /** The collection's `POST /books` (validation, barcode uniqueness, ids). */
  createBook: (req: MockRequest) => MockResponse
  newId: () => string
}

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 } as const

const BLANK: Omit<WishItem, "id" | "title" | "created_at" | "updated_at"> = {
  subtitle: null,
  authors: [],
  barcode: null,
  isbn10: null,
  publisher: null,
  published_date: null,
  language: null,
  page_count: null,
  summary: null,
  series_name: null,
  series_index: null,
  categories: [],
  binding: null,
  cover_image_id: null,
  metadata_source: null,
  priority: "medium",
  notes: null,
  target_price: null,
  target_currency: null,
  list_price: null,
  list_currency: null,
  live_price: null,
  live_currency: null,
  live_availability: null,
  live_source: null,
  live_url: null,
  live_checked_at: null,
  owned_book_id: null,
}

const daysAgo = (days: number) => new Date(Date.UTC(2026, 10, 30) - days * 86_400_000).toISOString()

const seed = (id: string, days: number, fields: Partial<WishItem> & { title: string }): WishItem => ({ ...BLANK, ...fields, id, created_at: daysAgo(days), updated_at: daysAgo(days) })

/** Codes the e2e suite uses: wished already, and one only the wishlist knows. */
export const WISH_CODES = {
  gormenghast: code13("978074939484"),
  solaris: code13("978015602760"),
  theWaves: code13("978014118270"),
} as const

/** A small, believable wishlist: every state the page draws (at your price, over it, sold out, no price, owned meanwhile). */
export const FIXTURE_WISHES: WishItem[] = [
  seed("w-gormenghast", 3, {
    title: "The Gormenghast Novels",
    authors: ["Mervyn Peake"],
    barcode: WISH_CODES.gormenghast,
    publisher: "Vintage",
    published_date: "1999",
    page_count: 1173,
    binding: "paperback",
    cover_image_id: "cover-wish-gormenghast",
    metadata_source: "openlibrary",
    priority: "high",
    notes: "The Vintage omnibus with the author's drawings, not the single volumes.",
    target_price: 20,
    target_currency: "EUR",
    list_price: 22,
    list_currency: "EUR",
    live_price: 18.5,
    live_currency: "EUR",
    live_availability: "in_stock",
    live_source: "googlebooks",
    live_url: "https://example.org/googlebooks/gormenghast",
    live_checked_at: daysAgo(1),
  }),
  seed("w-waves", 9, {
    title: "The Waves",
    authors: ["Virginia Woolf"],
    barcode: WISH_CODES.theWaves,
    publisher: "Penguin Modern Classics",
    published_date: "2000",
    page_count: 256,
    cover_image_id: "cover-wish-waves",
    priority: "high",
    target_price: 9,
    target_currency: "EUR",
    live_price: 12.99,
    live_currency: "EUR",
    live_availability: "in_stock",
    live_source: "googlebooks",
    live_checked_at: daysAgo(2),
  }),
  seed("w-middlemarch", 20, {
    title: "Middlemarch",
    subtitle: "A Study of Provincial Life",
    authors: ["George Eliot"],
    priority: "medium",
    notes: "Any good hardback. Ask at the Saturday book market.",
  }),
  seed("w-solaris", 31, {
    title: "Solaris",
    authors: ["Stanisław Lem"],
    barcode: WISH_CODES.solaris,
    publisher: "Faber",
    published_date: "2016",
    cover_image_id: "cover-wish-solaris",
    priority: "medium",
    list_price: 16,
    list_currency: "USD",
    live_availability: "out_of_stock",
    live_source: "googlebooks",
    live_checked_at: daysAgo(4),
  }),
  seed("w-wolf-hall", 45, {
    title: "Wolf Hall",
    authors: ["Hilary Mantel"],
    priority: "low",
    cover_image_id: "cover-wish-wolf-hall",
    list_price: 12.99,
    list_currency: "EUR",
    series_name: "Thomas Cromwell",
    series_index: 1,
  }),
  seed("w-left-hand", 60, {
    title: "The Left Hand of Darkness",
    authors: ["Ursula K. Le Guin"],
    barcode: "9780441478125", // owned meanwhile (a fixture book of the collection)
    priority: "low",
    cover_image_id: "cover-lhod-ol",
  }),
]

/** Case-, accent- and whitespace-insensitive title + first author, like `exporting/matching.title_key`. */
export function titleKey(title: string, authors: readonly string[]): string {
  const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().split(/\s+/).filter(Boolean).join(" ")
  return `${fold(title)}\u001f${fold(authors[0] ?? "")}`
}

const WRITABLE = new Set(Object.keys(BLANK).filter((k) => !k.startsWith("live_") && k !== "owned_book_id").concat(["title"]))
const BOOK_FIELDS = ["title", "subtitle", "authors", "barcode", "isbn10", "publisher", "published_date", "language", "page_count", "summary", "series_name", "series_index", "categories", "binding", "cover_image_id", "metadata_source"] as const

function unknownField(body: Record<string, unknown>, extra: string[] = []): string | null {
  return Object.keys(body).find((k) => !WRITABLE.has(k) && !extra.includes(k)) ?? null
}

export function createWishlistRoutes(deps: WishlistDeps, initial: WishItem[] = FIXTURE_WISHES) {
  const { json, fail, needAuth } = deps
  let items = initial.map((i) => ({ ...i }))
  const find = (id: string) => items.find((i) => i.id === id)
  const notFound = () => fail(404, "wishlist_item_not_found", "Wishlist item not found")
  const invalid = (field: string, message: string) => fail(422, "validation_error", "The request body is not valid", { errors: [{ loc: ["body", field], message, type: "value_error" }] })

  const ownedMatch = (item: Pick<WishItem, "barcode" | "title" | "authors">) => {
    const books = deps.books()
    if (item.barcode) return books.find((b) => b.barcode === item.barcode)?.id ?? null
    const key = titleKey(item.title, item.authors)
    return books.find((b) => titleKey(b.title, b.authors) === key)?.id ?? null
  }
  const present = (item: WishItem): WishItem => ({ ...item, owned_book_id: ownedMatch(item) })

  const guardBarcode = (barcode: unknown, exclude?: string): MockResponse | null => {
    if (typeof barcode !== "string" || !barcode) return null
    const owned = deps.books().find((b) => b.barcode === barcode)
    if (owned) return fail(409, "already_owned", `You already own the book with barcode ${barcode}`, { book_id: owned.id })
    const wished = items.find((i) => i.barcode === barcode && i.id !== exclude)
    return wished ? fail(409, "already_wished", `The book with barcode ${barcode} is already on your wishlist`, { item_id: wished.id }) : null
  }

  const list = (req: MockRequest): MockResponse => {
    const sorted = [...items].sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || String(b.created_at).localeCompare(String(a.created_at)))
    return needAuth(req) ?? json({ items: sorted.map(present), total: items.length, limit: 500, offset: 0 })
  }

  const create = (req: MockRequest): MockResponse => {
    const body = (req.body ?? {}) as Record<string, unknown> & { cover_url?: string | null }
    const stray = unknownField(body, ["cover_url"])
    if (stray) return invalid(stray, "Extra inputs are not permitted")
    if (typeof body.title !== "string" || !body.title.trim()) return invalid("title", "Field required")
    const conflict = guardBarcode(body.barcode)
    if (conflict) return conflict
    const { cover_url: coverUrl, ...fields } = body
    const cover = typeof coverUrl === "string" && coverUrl ? `cover-${coverUrl.split("/").pop()}` : null
    const now = new Date().toISOString()
    const item: WishItem = { ...BLANK, ...(fields as Partial<WishItem>), title: body.title.trim(), id: deps.newId(), cover_image_id: (fields.cover_image_id as string | null) ?? cover, created_at: now, updated_at: now }
    items = [item, ...items]
    return json(present(item), 201)
  }

  const patch = (req: MockRequest, id: string): MockResponse => {
    const item = find(id)
    if (!item) return notFound()
    const body = (req.body ?? {}) as Record<string, unknown>
    const stray = unknownField(body)
    if (stray) return invalid(stray, "Extra inputs are not permitted")
    if ("title" in body && !(typeof body.title === "string" && body.title.trim())) return invalid("title", "cannot be null")
    const conflict = body.barcode !== item.barcode ? guardBarcode(body.barcode, id) : null
    if (conflict) return conflict
    Object.assign(item, body, { updated_at: new Date().toISOString() })
    return json(present(item))
  }

  const remove = (id: string): MockResponse => {
    if (!find(id)) return notFound()
    items = items.filter((i) => i.id !== id)
    return { status: 204 }
  }

  const acquire = (req: MockRequest, id: string): MockResponse => {
    const item = find(id)
    if (!item) return notFound()
    const { extra, ...purchase } = (req.body ?? {}) as Record<string, unknown> & { extra?: Record<string, unknown> }
    const values = Object.fromEntries(BOOK_FIELDS.map((k) => [k, item[k]]))
    const live = { live_price: item.live_price, live_currency: item.live_currency, live_availability: item.live_availability, live_source: item.live_source, live_url: item.live_url, live_checked_at: item.live_checked_at }
    const created = deps.createBook({ ...req, body: { ...values, ...purchase, ...extra } })
    if (created.status !== 201) return created
    items = items.filter((i) => i.id !== id)
    // The latest quote travels with the book, like the backend's first price-history point.
    const book = deps.books().find((b) => b.id === (created.json as { id: string }).id)
    if (book && (item.live_price !== null || item.live_availability !== null)) Object.assign(book, live)
    return { ...created, json: { ...(created.json as object), ...(book && item.live_availability !== null ? live : {}) } }
  }

  const refresh = (id: string): MockResponse => {
    const item = find(id)
    if (!item) return notFound()
    if (!item.barcode) return fail(422, "no_barcode", "This book has no barcode, so providers cannot be asked for its price: add one first")
    const price = Math.round((item.live_price ?? item.list_price ?? 15) * 0.97 * 100) / 100
    Object.assign(item, { live_price: price, live_currency: item.live_currency ?? item.list_currency ?? "EUR", live_availability: "in_stock", live_source: "googlebooks", live_checked_at: new Date().toISOString() })
    return json({ item: present(item), answered: [{ provider: "googlebooks", price, currency: item.live_currency, availability: "in_stock", url: item.live_url }], no_data: [], failed: [] })
  }

  const matches = (req: MockRequest): MockResponse => {
    const barcode = req.search.get("barcode")?.replace(/[-\s]/g, "") || null
    const title = req.search.get("title")
    const key = title ? titleKey(title, [req.search.get("author") ?? ""].filter(Boolean)) : null
    const kind = (row: OwnedBook) => (barcode && row.barcode === barcode ? "barcode" : key && titleKey(row.title, row.authors) === key ? "title" : null)
    const ref = (row: OwnedBook) => ({ id: row.id, title: row.title, authors: row.authors, barcode: row.barcode, match: kind(row) })
    return json({ owned: deps.books().filter(kind).map(ref), wished: items.filter(kind).map(ref) })
  }

  type Route = [method: string, pattern: RegExp, handler: (req: MockRequest, ...groups: string[]) => MockResponse]
  const owner =
    (handler: (req: MockRequest, ...groups: string[]) => MockResponse) =>
    (req: MockRequest, ...groups: string[]) =>
      needAuth(req) ?? handler(req, ...groups)
  const routes: Route[] = [
    ["GET", /^\/wishlist$/, list],
    ["POST", /^\/wishlist$/, owner(create)],
    ["GET", /^\/wishlist\/matches$/, owner(matches)],
    ["GET", /^\/wishlist\/([^/]+)$/, owner((_r, id) => (find(id) ? json(present(find(id) as WishItem)) : notFound()))],
    ["PATCH", /^\/wishlist\/([^/]+)$/, owner(patch)],
    ["DELETE", /^\/wishlist\/([^/]+)$/, owner((_r, id) => remove(id))],
    ["POST", /^\/wishlist\/([^/]+)\/acquire$/, owner(acquire)],
    ["POST", /^\/wishlist\/([^/]+)\/live\/refresh$/, owner((_r, id) => refresh(id))],
  ]
  return {
    routes,
    reset: () => {
      items = initial.map((i) => ({ ...i }))
    },
  }
}
