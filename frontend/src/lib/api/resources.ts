/** Typed, validated fetchers — one function per endpoint. Hooks (./hooks) wrap these. */
import { api } from "./client"
import { downloadExport, uploadForm, type UploadProgress } from "./transfer"
import {
  apiTokensSchema,
  authStateSchema,
  barcodeLookupSchema,
  bookPageSchema,
  bookSchema,
  createdTokenSchema,
  facetsSchema,
  imageUploadSchema,
  importResultSchema,
  liveRefreshSchema,
  providersSchema,
  settingsSchema,
  textLookupSchema,
  okSchema,
  type AppSettingsUpdate,
  type BookCandidate,
  type BookInput,
  type BookPatch,
  type CsvSource,
  type ImportStrategy,
  type ProviderUpdate,
} from "./schemas"
import { toApiQuery, type BookFilters, type Paging } from "@/lib/filters/codec"

export const PAGE_SIZE = 60

export const booksApi = {
  list: (filters: BookFilters, paging: Paging, signal?: AbortSignal) =>
    api.get("/books", { query: toApiQuery(filters, paging), schema: bookPageSchema, signal }),
  get: (id: string, signal?: AbortSignal) => api.get(`/books/${encodeURIComponent(id)}`, { schema: bookSchema, signal }),
  byBarcode: (barcode: string) => api.get(`/books/by-barcode/${encodeURIComponent(barcode)}`, { schema: bookSchema }),
  create: (input: BookInput) => api.post("/books", input, { schema: bookSchema }),
  update: (id: string, patch: BookPatch) => api.patch(`/books/${encodeURIComponent(id)}`, patch, { schema: bookSchema }),
  remove: (id: string) => api.delete(`/books/${encodeURIComponent(id)}`),
  uploadCover: (id: string, file: File) => {
    const form = new FormData()
    form.set("file", file)
    return api.post(`/books/${encodeURIComponent(id)}/cover`, form, { schema: bookSchema })
  },
  coverFromUrl: (id: string, url: string) => api.post(`/books/${encodeURIComponent(id)}/cover-from-url`, { url }, { schema: bookSchema }),
  uploadFile: (id: string, file: File) => {
    const form = new FormData()
    form.set("file", file)
    return api.post(`/books/${encodeURIComponent(id)}/files`, form)
  },
  removeFile: (fileId: string) => api.delete(`/files/${encodeURIComponent(fileId)}`),
  refreshLive: (id: string) => api.post(`/books/${encodeURIComponent(id)}/live/refresh`, undefined, { schema: liveRefreshSchema }),
}

export const facetsApi = { get: (signal?: AbortSignal) => api.get("/facets", { schema: facetsSchema, signal }) }

export const imagesApi = {
  upload: (file: File | Blob) => {
    const form = new FormData()
    form.set("file", file)
    return api.post("/images", form, { schema: imageUploadSchema })
  },
}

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
  importCandidate: (candidate: BookCandidate, extra?: BookPatch) =>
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

export const dataApi = {
  /** `.codex` archive. Import options are multipart FORM fields (not query params). */
  importFile: (file: File, opts: ImportOptions & { includeSettings?: boolean }) =>
    uploadForm("/import", importForm(file, { dry_run: opts.dryRun, strategy: opts.strategy, include_settings: opts.includeSettings ?? false }), {
      schema: importResultSchema,
      onProgress: opts.onProgress,
      signal: opts.signal,
    }),
  importCsv: (file: File, opts: ImportOptions & { source: CsvSource }) =>
    uploadForm("/import/csv", importForm(file, { dry_run: opts.dryRun, strategy: opts.strategy, source: opts.source }), {
      schema: importResultSchema,
      onProgress: opts.onProgress,
      signal: opts.signal,
    }),
  /** Streams a `.codex` archive (see `downloadExport`). */
  exportArchive: downloadExport,
}
