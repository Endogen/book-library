/** Typed, validated fetchers — one function per endpoint. Hooks (./hooks) wrap these. */
import { api } from "./client"
import { postForm, type UploadProgress } from "../upload"
import {
  apiTokensSchema,
  authStateSchema,
  barcodeLookupSchema,
  bookIdsSchema,
  bookPageSchema,
  bookSchema,
  bulkDeleteResultSchema,
  bulkTagResultSchema,
  createdTokenSchema,
  facetsSchema,
  importResultSchema,
  loanPageSchema,
  loanSchema,
  quotePageSchema,
  quoteSchema,
  readingSchema,
  liveRefreshSchema,
  providersSchema,
  settingsSchema,
  textLookupSchema,
  okSchema,
  wishItemSchema,
  wishLiveRefreshSchema,
  wishMatchesSchema,
  wishPageSchema,
  type AppSettingsUpdate,
  type CandidateToImport,
  type BookInput,
  type BookPatch,
  type CsvSource,
  type ImportStrategy,
  type LoanInput,
  type LoanPatch,
  type QuoteInput,
  type QuotePatch,
  type ReadingInput,
  type ReadingPatch,
  type ProviderUpdate,
  type WishInput,
  type WishPatch,
  type WishPurchase,
} from "./schemas"
import { toApiQuery, toSortedFilterQuery, type BookFilters, type Paging } from "@/lib/filters/codec"

export const PAGE_SIZE = 60

export const booksApi = {
  list: (filters: BookFilters, paging: Paging, signal?: AbortSignal) =>
    api.get("/books", { query: toApiQuery(filters, paging), schema: bookPageSchema, signal }),
  /** Every id matching `filters` (no paging): "select all" over the whole filtered result. */
  ids: (filters: BookFilters, signal?: AbortSignal) => api.get("/books/ids", { query: toSortedFilterQuery(filters), schema: bookIdsSchema, signal }),
  get: (id: string, signal?: AbortSignal) => api.get(`/books/${encodeURIComponent(id)}`, { schema: bookSchema, signal }),
  create: (input: BookInput) => api.post("/books", input, { schema: bookSchema }),
  update: (id: string, patch: BookPatch) => api.patch(`/books/${encodeURIComponent(id)}`, patch, { schema: bookSchema }),
  remove: (id: string) => api.delete(`/books/${encodeURIComponent(id)}`),
  /** One transaction on the server, case-insensitive; the same service MCP's add_tags / remove_tags use. */
  bulkTags: (edit: { ids: readonly string[]; add?: readonly string[]; remove?: readonly string[] }) =>
    api.post("/books/bulk/tags", { ids: edit.ids, add: edit.add ?? [], remove: edit.remove ?? [] }, { schema: bulkTagResultSchema }),
  bulkDelete: (ids: readonly string[]) => api.post("/books/bulk/delete", { ids }, { schema: bulkDeleteResultSchema }),
  coverFromUrl: (id: string, url: string) => api.post(`/books/${encodeURIComponent(id)}/cover-from-url`, { url }, { schema: bookSchema }),
  removeFile: (fileId: string) => api.delete(`/files/${encodeURIComponent(fileId)}`),
  refreshLive: (id: string) => api.post(`/books/${encodeURIComponent(id)}/live/refresh`, undefined, { schema: liveRefreshSchema }),
}

const child = (bookId: string, kind: "readings" | "loans" | "quotes", id?: string) =>
  `/books/${encodeURIComponent(bookId)}/${kind}${id === undefined ? "" : `/${encodeURIComponent(id)}`}`

/**
 * A book's reading log, loans and quotes (docs/design/book-records.md). Writes are the owner's; each answers only the
 * child, so callers refetch the book afterwards (its mirrored status, dates and `lent_to` may have changed).
 */
export const recordsApi = {
  addReading: (bookId: string, input: ReadingInput) => api.post(child(bookId, "readings"), input, { schema: readingSchema }),
  updateReading: (bookId: string, id: string, patch: ReadingPatch) => api.patch(child(bookId, "readings", id), patch, { schema: readingSchema }),
  removeReading: (bookId: string, id: string) => api.delete(child(bookId, "readings", id)),
  addLoan: (bookId: string, input: LoanInput) => api.post(child(bookId, "loans"), input, { schema: loanSchema }),
  updateLoan: (bookId: string, id: string, patch: LoanPatch) => api.patch(child(bookId, "loans", id), patch, { schema: loanSchema }),
  removeLoan: (bookId: string, id: string) => api.delete(child(bookId, "loans", id)),
  addQuote: (bookId: string, input: QuoteInput) => api.post(child(bookId, "quotes"), input, { schema: quoteSchema }),
  updateQuote: (bookId: string, id: string, patch: QuotePatch) => api.patch(child(bookId, "quotes", id), patch, { schema: quoteSchema }),
  removeQuote: (bookId: string, id: string) => api.delete(child(bookId, "quotes", id)),
  /** Owner only. `open`: only the books still out (true) or only the returned loans (false). */
  loans: (q: { open?: boolean; limit?: number; offset?: number } = {}, signal?: AbortSignal) => api.get("/loans", { query: { open: q.open, limit: q.limit, offset: q.offset }, schema: loanPageSchema, signal }),
  /** Public (notes null for visitors). `q` matches the text, ignoring case and accents. */
  quotes: (q: { q?: string; book_id?: string; limit?: number; offset?: number } = {}, signal?: AbortSignal) =>
    api.get("/quotes", { query: { q: q.q || undefined, book_id: q.book_id, limit: q.limit, offset: q.offset }, schema: quotePageSchema, signal }),
}

/** The owner's wishlist (every route is owner-only). */
export const wishlistApi = {
  list: (signal?: AbortSignal) => api.get("/wishlist", { schema: wishPageSchema, signal }),
  get: (id: string, signal?: AbortSignal) => api.get(`/wishlist/${encodeURIComponent(id)}`, { schema: wishItemSchema, signal }),
  create: (input: WishInput) => api.post("/wishlist", input, { schema: wishItemSchema }),
  update: (id: string, patch: WishPatch) => api.patch(`/wishlist/${encodeURIComponent(id)}`, patch, { schema: wishItemSchema }),
  /** `keepalive`: the page sends a removal it was still offering to undo as the tab closes, so it must outlive the page. */
  remove: (id: string) => api.delete(`/wishlist/${encodeURIComponent(id)}`, { init: { keepalive: true } }),
  /** Bought it: the item becomes a book of the collection (one transaction); answers the new book. */
  acquire: (id: string, purchase: WishPurchase) => api.post(`/wishlist/${encodeURIComponent(id)}/acquire`, purchase, { schema: bookSchema }),
  refreshLive: (id: string) => api.post(`/wishlist/${encodeURIComponent(id)}/live/refresh`, undefined, { schema: wishLiveRefreshSchema }),
  /** Owned and wished books that are this one (same barcode, or same title and first author). */
  matches: (q: { barcode?: string | null; title?: string | null; author?: string | null }, signal?: AbortSignal) =>
    api.get("/wishlist/matches", { query: { barcode: q.barcode || undefined, title: q.title || undefined, author: q.author || undefined }, schema: wishMatchesSchema, signal }),
}

export const facetsApi = { get: (signal?: AbortSignal) => api.get("/facets", { schema: facetsSchema, signal }) }

export const providersApi = {
  list: () => api.get("/providers", { schema: providersSchema }),
  update: (key: string, update: ProviderUpdate) => api.put(`/providers/${encodeURIComponent(key)}`, update),
  test: (key: string) => api.post(`/providers/${encodeURIComponent(key)}/test`, undefined, { schema: okSchema }),
}

export const lookupApi = {
  barcode: (code: string, provider?: string) =>
    api.get(`/lookup/barcode/${encodeURIComponent(code)}`, { query: { provider }, schema: barcodeLookupSchema }),
  text: (title: string, author: string, provider?: string) =>
    api.get("/lookup/text", { query: { title, author, provider }, schema: textLookupSchema }),
  importCandidate: (candidate: CandidateToImport, extra?: BookPatch) =>
    api.post("/lookup/candidate/import", { candidate, extra }, { schema: bookSchema }),
}

export const authApi = {
  me: (signal?: AbortSignal) => api.get("/auth/me", { schema: authStateSchema, signal }),
  login: (password: string) => api.post("/auth/login", { password }, { schema: authStateSchema }),
  logout: () => api.post("/auth/logout"),
  setup: (password: string) => api.post("/auth/setup", { password }, { schema: authStateSchema }),
  changePassword: (current: string, next: string) =>
    api.post("/auth/change-password", { current_password: current, new_password: next }),
}

export const settingsApi = {
  get: () => api.get("/settings", { schema: settingsSchema }),
  put: (settings: AppSettingsUpdate) => api.put("/settings", settings, { schema: settingsSchema }),
}

export const tokensApi = {
  list: () => api.get("/tokens", { schema: apiTokensSchema }),
  create: (name: string) => api.post("/tokens", { name }, { schema: createdTokenSchema }),
  revoke: (id: string) => api.delete(`/tokens/${encodeURIComponent(id)}`),
}

export interface ImportOptions {
  dryRun: boolean
  strategy: ImportStrategy
  onProgress?: (progress: UploadProgress) => void
  signal?: AbortSignal
}

function importForm(file: File, fields: Record<string, string | boolean>): FormData {
  const form = new FormData()
  form.set("file", file)
  for (const [key, value] of Object.entries(fields)) form.set(key, String(value))
  return form
}

const importResult = (path: string, form: FormData, opts: ImportOptions) => postForm({ path, form, schema: importResultSchema, onProgress: opts.onProgress, signal: opts.signal })

export const dataApi = {
  /** `.codex` archive. Import options are multipart FORM fields (not query params). */
  importFile: (file: File, opts: ImportOptions & { includeSettings?: boolean }) =>
    importResult("/import", importForm(file, { dry_run: opts.dryRun, strategy: opts.strategy, include_settings: opts.includeSettings ?? false }), opts),
  importCsv: (file: File, opts: ImportOptions & { source: CsvSource }) =>
    importResult("/import/csv", importForm(file, { dry_run: opts.dryRun, strategy: opts.strategy, source: opts.source }), opts),
}
