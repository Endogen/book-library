/**
 * Mock of Settings › Data and Security (backend `api/transfer.py`, `api/auth.py`, docs/EXPORT_FORMAT.md):
 *
 *   POST /export, GET /export      a real `.codex` ZIP of the mock library (books.jsonl, digital copies, settings, manifest)
 *   POST /import                   reads an uploaded `.codex` (any archive the backend or this mock wrote)
 *   POST /import/csv               a Goodreads or generic CSV (fixtures/csv-import.ts)
 *   GET  /import/csv/template      the backend's template, byte for byte
 *   POST /auth/change-password     checks the current password, 403 / 422 like the backend
 *
 * Imports take the backend's decisions (match by id, barcode, then title + first author; `skip` lists differences as
 * conflicts, `update` fills and merges; a dry run writes nothing and previews the first 500 records) and really add the
 * books to the mock library. Covers inside an archive are not kept (the mock stores no image uploads), and the fixture
 * covers are SVG, which the format does not carry, so exports hold no `images/*` entries.
 *
 * The mock is synchronous, but reading an upload (inflating a ZIP) is not: every host turns a multipart request into an
 * `UploadBody` with `readUpload` first, so routes see plain JSON, which the demo's replay log can keep.
 */
import type { Book, BookFileMeta, ImportResult, PricePoint } from "../src/lib/api/schemas"
import { FIXTURE_BOOKS, type FixtureBook } from "./books.ts"
import { CSV_SOURCES, CSV_TEMPLATE, CsvProblem, parseMapping, readCsv, type CsvSource } from "./csv-import.ts"
import { validateBookInput, type MockProvider } from "./lookup.ts"
import type { MockRequest, MockResponse } from "./mock-api.ts"
import { buildZip, readZipDocs, sha256Hex, type ZipDocs, type ZipInput } from "./zip.ts"

type Json = (data: unknown, status?: number, headers?: Record<string, string>) => MockResponse
type Fail = (status: number, code: string, message: string, details?: unknown) => MockResponse
type FieldError = { loc: string[]; message: string; type: string }
type ImportAction = "import" | "update" | "skip"
type Strategy = "skip" | "update"

const encoder = new TextEncoder()

/* ------------------------------------------------------------------ uploads */

export interface UploadedFile {
  filename: string
  size: number
  /** Decoded text of a `.csv` upload (UTF-8, else Windows-1252); null for anything else. */
  text: string | null
  /** A `.codex`/`.zip` upload: its entry names and the JSON documents a library archive carries; null when not a ZIP. */
  archive: ZipDocs | null
}

/** What a host hands the mock as `body` for a multipart request. */
export interface UploadBody {
  kind: "multipart"
  fields: Record<string, string>
  file: UploadedFile | null
}

const TEXT_LIMIT = 8 * 1024 * 1024
const ARCHIVE_DOCS = ["manifest.json", "books.jsonl", "settings.json", "provider_settings.json", "dashboards.json"]

function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder("windows-1252").decode(bytes)
  }
}

function indexOf(haystack: Uint8Array, needle: Uint8Array, from: number): number {
  outer: for (let i = from; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer
    return i
  }
  return -1
}

interface Part {
  name: string
  filename: string | null
  type: string
  data: Uint8Array
}

const SEPARATOR = encoder.encode("\r\n\r\n")

/** One part between two boundaries (`start` just after the first, `next` at the second). */
function readPart(bytes: Uint8Array, start: number, next: number): Part | null {
  const headerEnd = indexOf(bytes, SEPARATOR, start)
  if (headerEnd < 0 || headerEnd > next) return null
  const headers = new TextDecoder().decode(bytes.subarray(start, headerEnd))
  const name = /\bname="([^"]*)"/i.exec(headers)?.[1]
  if (name === undefined) return null
  return {
    name,
    filename: /\bfilename="([^"]*)"/i.exec(headers)?.[1] ?? null,
    type: /content-type:\s*([^\r\n]+)/i.exec(headers)?.[1].trim() ?? "",
    data: bytes.subarray(headerEnd + 4, Math.max(headerEnd + 4, next - 2)),
  }
}

/** RFC 7578 parts. Hand-rolled: `Response.formData()` is not usable in every runtime the mock runs in (jsdom tests). */
function multipartParts(bytes: Uint8Array, boundary: string): Part[] {
  const delimiter = encoder.encode(`--${boundary}`)
  const parts: Part[] = []
  for (let at = indexOf(bytes, delimiter, 0); at >= 0; ) {
    const start = at + delimiter.length
    const next = indexOf(bytes, delimiter, start)
    if (next < 0) break
    const part = readPart(bytes, start, next)
    if (part) parts.push(part)
    at = next
  }
  return parts
}

async function uploadedFile(part: Part & { filename: string }): Promise<UploadedFile> {
  const isCsv = /\.(csv|tsv)$/i.test(part.filename) || part.type.includes("csv")
  const isZip = /\.(codex|zip)$/i.test(part.filename) && part.data[0] === 0x50 && part.data[1] === 0x4b
  const wanted = (name: string, size: number) => ARCHIVE_DOCS.includes(name) && size <= TEXT_LIMIT
  return {
    filename: part.filename,
    size: part.data.length,
    text: isCsv && part.data.length <= TEXT_LIMIT ? decodeText(part.data) : null,
    archive: isZip ? await readZipDocs(part.data, wanted) : null,
  }
}

/**
 * Reads a multipart request the way the mock needs it; null for any other content type. Only an import's file is
 * looked into (`.csv` text, `.codex`/`.zip` documents), so covers and digital copies stay a few bytes of metadata.
 */
export async function readUpload(contentType: string | null | undefined, raw: ArrayBuffer | Uint8Array | null | undefined): Promise<UploadBody | null> {
  const boundary = /multipart\/form-data.*;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType ?? "")
  if (!raw || !boundary) return null
  try {
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw)
    const parts = multipartParts(bytes, boundary[1] ?? boundary[2])
    const fields = Object.fromEntries(parts.filter((p) => p.filename === null).map((p) => [p.name, new TextDecoder().decode(p.data)]))
    const filePart = parts.find((p): p is Part & { filename: string } => p.name === "file" && p.filename !== null)
    return { kind: "multipart", fields, file: filePart ? await uploadedFile(filePart) : null }
  } catch {
    return null
  }
}

/* ------------------------------------------------------------------ context */

interface MockSettings {
  ui: { columns: string[]; default_view: string }
  currency: string
  locale: string
}
type SettingsPatch = { ui: Partial<MockSettings["ui"]>; currency?: string; locale?: string }

export interface TransferContext {
  json: Json
  fail: Fail
  needAuth: (req: MockRequest) => MockResponse | null
  books: () => FixtureBook[]
  /** Puts imported books at the top of the collection. */
  addBooks: (added: FixtureBook[]) => void
  /** Applies an import's changes to a book through the collection's rules (the reading status and borrower become log entries). */
  updateBook: (book: FixtureBook, changes: Partial<Book>) => void
  newBookId: () => string
  /** The bytes a digital copy serves (its sample document), null when there are none. */
  fileBytes: (file: BookFileMeta) => Uint8Array | null
  settings: () => MockSettings
  putSettings: (patch: SettingsPatch) => void
  providers: () => MockProvider[]
  checkPassword: (given: string) => boolean
  setPassword: (next: string) => void
}

const SESSION_COOKIE = "codex_session=mock; Path=/; HttpOnly; SameSite=Lax"
const disposition = (name: string) => `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`

/** Columns of a `books.jsonl` record that are book fields (the rest: id, images, timestamps, history, files). */
const RECORD_FIELDS = [
  "title", "subtitle", "authors", "barcode", "isbn10", "publisher", "published_date", "language", "page_count", "summary",
  "series_name", "series_index", "edition", "binding", "rarity", "rating", "spine_color", "dimensions", "tags", "categories",
  "condition", "buy_price", "buy_currency", "buy_date", "bought_at", "is_signed", "is_first_edition", "read_status",
  "started_date", "read_date", "location", "lent_to", "notes", "metadata_source",
  "live_price", "live_currency", "live_availability", "live_source", "live_url", "live_checked_at",
] as const satisfies readonly (keyof Book)[]

const emptyOf = (v: unknown) => (Array.isArray(v) ? [] : typeof v === "boolean" ? false : null)
/** A book with every field empty: what an import fills. */
const BLANK: FixtureBook = { ...(Object.fromEntries(Object.entries(FIXTURE_BOOKS[0]).map(([k, v]) => [k, emptyOf(v)])) as unknown as FixtureBook), read_status: "unread" }

const stripMarks = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim()
const titleKey = (title: string, authors: string[]) => `${stripMarks(title)}|${stripMarks(authors[0] ?? "")}`
const isEmpty = (v: unknown) => v == null || v === false || v === "unread" || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && v.length === 0)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const samePoint = (p: PricePoint, q: PricePoint) => p.checked_at === q.checked_at && p.source === q.source && p.price === q.price && p.currency === q.currency && p.availability === q.availability
const keyOf = (fields: Partial<Book>) => titleKey(fields.title ?? "", fields.authors ?? [])
/** A preserved id that belongs to a book with another barcode: the record becomes a new book. */
const idCollision = (owner: FixtureBook | undefined, fields: Partial<Book>): owner is FixtureBook => !!owner?.barcode && !!fields.barcode && owner.barcode !== fields.barcode
const previewRow = (item: Incoming, action: ImportAction) => ({ line: item.line, title: item.fields.title ?? "", authors: item.fields.authors ?? [], barcode: item.fields.barcode ?? null, action })
const byCreated = (a: FixtureBook, b: FixtureBook) => (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id)

interface Incoming {
  line: number
  fields: Partial<Book>
  warnings: string[]
  id?: string | null
  createdAt?: string | null
  updatedAt?: string | null
  prices?: PricePoint[]
  files?: Omit<BookFileMeta, "id" | "book_id">[]
}
type Parsed = Incoming | { line: number; error: string }

/* ----------------------------------------------------------- validation */

function stringError(field: string, value: unknown, min: number): FieldError | null {
  const loc = ["body", field]
  if (value === undefined) return { loc, message: "Field required", type: "missing" }
  if (typeof value !== "string") return { loc, message: "Input should be a valid string", type: "string_type" }
  if (value.length < min) return { loc, message: `String should have at least ${min} character${min === 1 ? "" : "s"}`, type: "string_too_short" }
  return value.length > 256 ? { loc, message: "String should have at most 256 characters", type: "string_too_long" } : null
}

function idsError(ids: unknown): FieldError | null {
  const loc = ["body", "ids"]
  if (ids == null) return null
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) return { loc, message: "Input should be a valid list", type: "list_type" }
  if (ids.length < 1) return { loc, message: "List should have at least 1 item after validation", type: "too_short" }
  return ids.length > 10_000 ? { loc, message: "List should have at most 10000 items after validation", type: "too_long" } : null
}

function exportBodyErrors(body: Record<string, unknown>): FieldError[] {
  const extra = Object.keys(body)
    .filter((k) => !["ids", "include_files", "include_images"].includes(k))
    .map((k) => ({ loc: ["body", k], message: "Extra inputs are not permitted", type: "extra_forbidden" }))
  const flags = (["include_files", "include_images"] as const)
    .filter((k) => k in body && typeof body[k] !== "boolean")
    .map((k) => ({ loc: ["body", k], message: "Input should be a valid boolean", type: "bool_type" }))
  return [...extra, ...[idsError(body.ids)].filter((e): e is FieldError => e !== null), ...flags]
}

const BOOL: Record<string, boolean> = { true: true, "1": true, yes: true, on: true, t: true, y: true, false: false, "0": false, no: false, off: false, f: false, n: false }
const choices = (allowed: readonly string[]) => allowed.map((a) => `'${a}'`).join(", ").replace(/, ([^,]*)$/, " or $1")

/** The form fields of an import, parsed like FastAPI parses `Form()` booleans and enums. */
function formOptions(fields: Record<string, string>, bools: string[], enums: [string, readonly string[]][]) {
  const errors: FieldError[] = []
  const out: Record<string, string | boolean> = {}
  for (const key of bools) {
    const raw = (fields[key] ?? "false").toLowerCase()
    if (raw in BOOL) out[key] = BOOL[raw]
    else errors.push({ loc: ["body", key], message: "Input should be a valid boolean, unable to interpret input", type: "bool_parsing" })
  }
  for (const [key, allowed] of enums) {
    const value = fields[key] ?? allowed[0]
    if (allowed.includes(value)) out[key] = value
    else errors.push({ loc: ["body", key], message: `Input should be ${choices(allowed)}`, type: "enum" })
  }
  return { errors, out }
}

const STRATEGIES = ["skip", "update"] as const
const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every((c) => typeof c === "string")
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)

/** Strict JSON types of a `books.jsonl` record, like the backend (`"12"` is not a page count). */
const TYPE_CHECKS: [field: string, ok: (v: unknown) => boolean, message: string][] = [
  ["title", (v) => typeof v === "string", "Input should be a valid string"],
  ["authors", (v) => v === undefined || isStringList(v), "Input should be a valid list"],
  ["tags", (v) => v === undefined || isStringList(v), "Input should be a valid list"],
  ["categories", (v) => v === undefined || isStringList(v), "Input should be a valid list"],
  ["page_count", (v) => v == null || Number.isInteger(v), "Input should be a valid integer"],
  ["rating", (v) => v == null || typeof v === "number", "Input should be a valid number"],
]

/** Type errors of a record, then the book editor's checks. */
function recordProblems(rec: Record<string, unknown>, fields: Partial<Book>, fail: Fail): string[] {
  const problems = TYPE_CHECKS.filter(([field, ok]) => !ok(rec[field])).map(([field, , message]) => `${field}: ${message}`)
  if (problems.length) return problems
  const failed = validateBookInput(fields as Record<string, unknown>, fail)?.json as { error?: { details?: { errors?: FieldError[] } } } | undefined
  return (failed?.error?.details?.errors ?? []).map((e) => `${e.loc[1]}: ${e.message}`)
}

const textOf = (rec: Record<string, unknown>, key: string) => (typeof rec[key] === "string" ? (rec[key] as string) : null)

function fileMeta(f: Record<string, unknown>, path: string): NonNullable<Incoming["files"]>[number] {
  const kind = (textOf(f, "kind") ?? "other") as BookFileMeta["kind"]
  const filename = textOf(f, "filename") ?? path.slice(path.lastIndexOf("/") + 1)
  return { kind, filename, mime: textOf(f, "mime"), size_bytes: Number(f.size_bytes ?? 0), sha256: textOf(f, "sha256"), has_text: kind === "txt" || kind === "md", created_at: textOf(f, "created_at") }
}

/** The digital copies of a record that the archive really holds (the mock serves its sample document for each). */
function recordFiles(rec: Record<string, unknown>, names: Set<string>, warnings: string[]): NonNullable<Incoming["files"]> {
  return (Array.isArray(rec.files) ? rec.files.filter(isRecord) : []).flatMap((f) => {
    const path = textOf(f, "path")
    if (path && names.has(path)) return [fileMeta(f, path)]
    warnings.push(`digital copy ${textOf(f, "filename") ?? path} not imported: it is missing from the archive`)
    return []
  })
}

function codexLine(line: number, raw: unknown, names: Set<string>, fail: Fail): Parsed {
  if (!isRecord(raw)) return { line, error: "Input should be a valid dictionary" }
  const rec = raw
  const fields = Object.fromEntries(RECORD_FIELDS.filter((k) => k in rec).map((k) => [k, rec[k]])) as Partial<Book>
  const problems = recordProblems(rec, fields, fail)
  if (problems.length) return { line, error: problems.join("; ") }
  const warnings: string[] = []
  const files = recordFiles(rec, names, warnings)
  const prices = (Array.isArray(rec.price_history) ? (rec.price_history as PricePoint[]) : []).filter((p) => typeof p?.checked_at === "string")
  return { line, fields: { authors: [], ...fields }, warnings, id: textOf(rec, "id"), createdAt: textOf(rec, "created_at"), updatedAt: textOf(rec, "updated_at"), prices, files }
}

function parseJsonl(jsonl: string, names: Set<string>, fail: Fail): Parsed[] {
  return jsonl.split("\n").flatMap((text, i): Parsed[] => {
    if (!text.trim()) return []
    try {
      return [codexLine(i + 1, JSON.parse(text), names, fail)]
    } catch (error) {
      return [{ line: i + 1, error: `Invalid JSON: ${(error as Error).message}` }]
    }
  })
}

const countCovers = (jsonl: string) => (jsonl.match(/"cover_image":\s*"/g) ?? []).length

const majorVersion = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : typeof v === "string" && /^\d+(\.\d+)*$/.test(v) ? Number.parseInt(v, 10) : null)
const versionRepr = (v: unknown) => (typeof v === "string" ? `'${v}'` : String(v))

/** `manifest.json` problems, or the manifest. */
function checkManifest(docs: Record<string, string>, fail: Fail): { error: MockResponse } | { manifest: Record<string, unknown> } {
  const doc = parseDoc(docs, "manifest.json", fail)
  if ("error" in doc) return doc
  const m = doc.value
  if (m === undefined) return { error: fail(422, "invalid_archive", "Archive has no manifest.json") }
  if (!isRecord(m)) return { error: fail(422, "invalid_archive", "manifest.json must be a JSON object") }
  if (m.format !== "codex-library") return { error: fail(422, "invalid_archive", "Not a Codex library archive (format must be 'codex-library')") }
  if (majorVersion(m.version) !== 1) return { error: fail(422, "unsupported_format_version", `Archive format version ${versionRepr(m.version)} is not supported`, { supported_versions: [1] }) }
  return { manifest: m }
}

/** The archive checks the backend runs before reading a record; the error, or the `books.jsonl` text. */
function checkArchive(zip: ZipDocs, fail: Fail): { error: MockResponse } | { jsonl: string } {
  const checked = checkManifest(zip.docs, fail)
  if ("error" in checked) return checked
  const m = checked.manifest
  const jsonl = zip.docs["books.jsonl"]
  if (jsonl === undefined) return { error: fail(422, "invalid_archive", "Archive has no books.jsonl") }
  const expected = (m.entries as Record<string, { sha256?: unknown }> | undefined)?.["books.jsonl"]?.sha256
  if (typeof expected === "string" && expected !== sha256Hex(encoder.encode(jsonl))) return { error: fail(422, "archive_integrity_error", "books.jsonl does not match the manifest hash") }
  return { jsonl }
}

function parseDoc(docs: Record<string, string>, name: string, fail: Fail): { value?: unknown } | { error: MockResponse } {
  if (!(name in docs)) return {}
  try {
    return { value: JSON.parse(docs[name]) }
  } catch (error) {
    return { error: fail(422, "invalid_archive", `${name} is not valid JSON: ${(error as Error).message}`) }
  }
}

const VIEWS = ["list", "shelf", "library"]

/** The public settings of a `settings.json` the settings screen would accept. */
function settingsPatch(doc: unknown): SettingsPatch {
  const patch: SettingsPatch = { ui: {} }
  if (!doc || typeof doc !== "object") return patch
  const d = doc as Record<string, unknown>
  if (isStringList(d["ui.columns"])) patch.ui.columns = d["ui.columns"]
  if (typeof d["ui.default_view"] === "string" && VIEWS.includes(d["ui.default_view"])) patch.ui.default_view = d["ui.default_view"]
  if (typeof d.currency === "string") patch.currency = d.currency
  if (typeof d.locale === "string") patch.locale = d.locale
  return patch
}

/** Flags of the providers this mock knows, from `provider_settings.json` rows. */
function providerChanges(rows: unknown, providers: MockProvider[]): [MockProvider, Record<string, unknown>][] {
  const wanted = { enabled: "boolean", is_default: "boolean", priority: "number" }
  return (Array.isArray(rows) ? (rows as Record<string, unknown>[]) : []).flatMap((row): [MockProvider, Record<string, unknown>][] => {
    const provider = providers.find((p) => p.key === row?.key)
    return provider ? [[provider, Object.fromEntries(Object.entries(wanted).filter(([k, type]) => typeof row[k] === type).map(([k]) => [k, row[k]]))]] : []
  })
}

/* ------------------------------------------------------------------ routes */

export function createTransferRoutes(ctx: TransferContext) {
  const { json, fail, needAuth } = ctx
  const invalid = (errors: FieldError[]) => fail(422, "validation_error", "Request validation failed", { errors })

  const changePassword = (req: MockRequest): MockResponse => {
    const denied = needAuth(req)
    if (denied) return denied
    const body = (req.body ?? {}) as Record<string, unknown>
    const errors = [stringError("current_password", body.current_password, 1), stringError("new_password", body.new_password, 8)].filter((e): e is FieldError => e !== null)
    if (errors.length) return invalid(errors)
    if (!ctx.checkPassword(body.current_password as string)) return fail(403, "invalid_current_password", "Current password is incorrect")
    ctx.setPassword(body.new_password as string)
    return json({ authenticated: true }, 200, { "set-cookie": SESSION_COOKIE })
  }

  /* -------------------------------------------------------------- export */

  function record(book: FixtureBook, files: object[]) {
    const points = [...book.price_history].sort((a, b) => a.checked_at.localeCompare(b.checked_at) || (a.id ?? "").localeCompare(b.id ?? ""))
    return {
      ...Object.fromEntries(RECORD_FIELDS.map((k) => [k, book[k] ?? null])),
      id: book.id,
      cover_image: null,
      spine_image: null,
      created_at: book.created_at,
      updated_at: book.updated_at,
      price_history: points.map((p) => ({ id: p.id ?? null, price: p.price, currency: p.currency, availability: p.availability, source: p.source, checked_at: p.checked_at })),
      files,
    }
  }

  /** The `files/<book_id>/<name>` entries of one book and their `files[]` rows. */
  function bookFiles(book: FixtureBook, entries: ZipInput[]): object[] {
    const used = new Set<string>()
    return [...book.files]
      .sort((a, b) => a.filename.localeCompare(b.filename))
      .flatMap((file) => {
        const data = ctx.fileBytes(file)
        if (!data) return []
        const sha256 = sha256Hex(data)
        const dot = file.filename.lastIndexOf(".") > 0 ? file.filename.lastIndexOf(".") : file.filename.length
        const name = used.has(file.filename) ? `${file.filename.slice(0, dot)}-${sha256.slice(0, 8)}${file.filename.slice(dot)}` : file.filename
        used.add(file.filename)
        const path = `files/${book.id}/${name}`
        entries.push({ name: path, data })
        return [{ id: file.id, filename: file.filename, kind: file.kind, mime: file.mime, size_bytes: data.length, sha256, path, created_at: file.created_at }]
      })
  }

  function settingsEntries(): ZipInput[] {
    const s = ctx.settings()
    const providers = [...ctx.providers()]
      .sort((a, b) => a.priority - b.priority)
      .map((p) => ({ key: p.key, enabled: p.enabled, is_default: p.is_default, priority: p.priority, config: Object.fromEntries(Object.entries(p.config ?? {}).filter(([field]) => !p.config_schema.some((f) => f.field === field && f.secret))) }))
    return [
      { name: "provider_settings.json", data: encoder.encode(JSON.stringify(providers)) },
      { name: "settings.json", data: encoder.encode(JSON.stringify({ "ui.columns": s.ui.columns, "ui.default_view": s.ui.default_view, currency: s.currency, locale: s.locale })) },
    ]
  }

  function archive(selection: FixtureBook[], scope: "all" | "selection", includeFiles: boolean, includeImages: boolean): Uint8Array {
    const fileEntries: ZipInput[] = []
    const lines = selection.map((book) => `${JSON.stringify(record(book, includeFiles ? bookFiles(book, fileEntries) : []))}\n`)
    const entries: ZipInput[] = [{ name: "books.jsonl", data: encoder.encode(lines.join("")) }, ...fileEntries, ...(scope === "all" ? settingsEntries() : [])]
    const manifest = {
      format: "codex-library",
      version: 1,
      exported_at: `${new Date().toISOString().slice(0, 19)}Z`,
      generator: "codex-mock/1.0",
      scope,
      counts: { books: selection.length, images: 0, files: fileEntries.length },
      include_files: includeFiles,
      include_images: includeImages,
      entries: Object.fromEntries(entries.map((e) => [e.name, { sha256: sha256Hex(e.data), size: e.data.length }])),
    }
    return buildZip([...entries, { name: "manifest.json", data: encoder.encode(JSON.stringify(manifest, null, 2)) }])
  }

  const exportResponse = (ids: string[] | null, includeFiles: boolean, includeImages: boolean): MockResponse => {
    const books = ctx.books()
    const wanted = ids ? new Set(ids) : null
    const missing = [...(wanted ?? [])].filter((id) => !books.some((b) => b.id === id))
    if (missing.length) return fail(404, "book_not_found", `${missing.length} selected book(s) do not exist`, { missing_ids: missing })
    const selection = (wanted ? books.filter((b) => wanted.has(b.id)) : [...books]).sort(byCreated)
    const zip = archive(selection, wanted ? "selection" : "all", includeFiles, includeImages)
    const name = `codex-export-${new Date().toISOString().slice(0, 10)}.codex`
    return { status: 200, body: zip, headers: { "content-type": "application/zip", "content-disposition": disposition(name), "content-length": String(zip.length), "cache-control": "no-store" } }
  }

  const exportPost = (req: MockRequest): MockResponse => {
    const denied = needAuth(req)
    if (denied) return denied
    const body = (req.body ?? {}) as Record<string, unknown>
    const errors = exportBodyErrors(body)
    if (errors.length) return invalid(errors)
    return exportResponse((body.ids as string[] | null | undefined) ?? null, body.include_files !== false, body.include_images !== false)
  }

  const exportGet = (req: MockRequest): MockResponse => {
    const denied = needAuth(req)
    if (denied) return denied
    const raw = req.search.get("ids")
    const ids = raw === null ? null : raw.split(",").map((id) => id.trim()).filter(Boolean)
    return exportResponse(ids, req.search.get("include_files") !== "false", req.search.get("include_images") !== "false")
  }

  /* -------------------------------------------------------------- import */

  function uploadOf(req: MockRequest): UploadBody | MockResponse {
    const body = req.body as UploadBody | null
    if (body?.kind === "multipart" && body.file) return body
    return invalid([{ loc: ["body", "file"], message: "Field required", type: "missing" }])
  }

  /** Runs one import: decisions first (all of them, also for a dry run), then the writes. */
  function runImport(items: Parsed[], dryRun: boolean, strategy: Strategy): ImportResult {
    const result: ImportResult = { imported: 0, skipped: 0, updated: 0, conflicts: [], errors: [], warnings: [], dry_run: dryRun, items_preview: dryRun ? [] : null, settings_imported: null, wishlist: null }
    const current = ctx.books()
    const byId = new Map(current.map((b) => [b.id, b]))
    const byBarcode = new Map(current.filter((b) => b.barcode).map((b) => [b.barcode as string, b]))
    const byKey = new Map(current.map((b) => [titleKey(b.title, b.authors), b]))
    const planned = new Set<string>()
    const creates: Incoming[] = []
    const updates: [FixtureBook, Partial<Book>, PricePoint[]][] = []

    /** The book this record is, or undefined for a new one (an id that belongs to another barcode is a new one). */
    const match = (item: Incoming): FixtureBook | undefined => {
      const owner = byId.get(item.id ?? "")
      if (idCollision(owner, item.fields)) {
        result.conflicts.push({ title: item.fields.title as string, reason: "id belongs to a different book (other barcode); imported with a new id", existing_id: owner.id })
        return undefined
      }
      return owner ?? byBarcode.get(item.fields.barcode ?? "") ?? byKey.get(keyOf(item.fields))
    }

    const skip = (): ImportAction => {
      result.skipped++
      return "skip"
    }

    const keepBarcode = (book: FixtureBook, item: Incoming, changes: Partial<Book>) => {
      const owner = changes.barcode ? byBarcode.get(changes.barcode) : undefined
      if (!owner || owner === book) return
      delete changes.barcode
      delete changes.isbn10
      result.conflicts.push({ title: item.fields.title as string, reason: `barcode ${item.fields.barcode} belongs to another book; kept the existing one`, existing_id: owner.id })
    }

    const existingAction = (book: FixtureBook, item: Incoming): ImportAction => {
      const differing = Object.entries(item.fields).filter(([k, v]) => !isEmpty(v) && !same(v, book[k as keyof Book]))
      if (strategy === "skip") {
        const fields = differing.map(([k]) => k).sort().join(", ")
        if (fields) result.conflicts.push({ title: item.fields.title as string, reason: `already in the library with different ${fields}; use strategy 'update' to merge`, existing_id: book.id })
        return skip()
      }
      const newer = !item.updatedAt || !book.updated_at || item.updatedAt > book.updated_at
      const changes: Partial<Book> = Object.fromEntries(differing.filter(([k]) => newer || isEmpty(book[k as keyof Book])))
      keepBarcode(book, item, changes)
      const prices = (item.prices ?? []).filter((p) => !book.price_history.some((q) => samePoint(p, q)))
      if (Object.keys(changes).length === 0 && prices.length === 0) return skip()
      result.updated++
      updates.push([book, changes, prices])
      return "update"
    }

    const newAction = (item: Incoming): ImportAction => {
      const key = keyOf(item.fields)
      if (planned.has(key) || (item.fields.barcode && planned.has(item.fields.barcode))) return skip()
      result.imported++
      creates.push(item)
      planned.add(key)
      if (item.fields.barcode) planned.add(item.fields.barcode)
      return "import"
    }

    for (const item of items) {
      if ("error" in item) {
        result.errors.push({ line: item.line, message: item.error })
        continue
      }
      result.warnings.push(...item.warnings.map((message) => ({ line: item.line, message })))
      const existing = match(item)
      const action = existing ? existingAction(existing, item) : newAction(item)
      if (result.items_preview && result.items_preview.length < 500) result.items_preview.push(previewRow(item, action))
    }
    if (!dryRun) write(creates, updates)
    return result
  }

  function write(creates: Incoming[], updates: [FixtureBook, Partial<Book>, PricePoint[]][]) {
    // Every id first: the demo's pool may run out, and then nothing may have changed yet.
    const taken = new Set(ctx.books().map((b) => b.id))
    const ids = creates.map(() => {
      const base = ctx.newBookId()
      let id = base
      for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
      taken.add(id)
      return id
    })
    const now = new Date().toISOString()
    for (const [book, changes, prices] of updates) {
      ctx.updateBook(book, changes)
      Object.assign(book, { updated_at: now, price_history: [...book.price_history, ...prices] })
    }
    ctx.addBooks(creates.map((item, i) => newBook(ids[i], item, now)))
  }

  function newBook(id: string, item: Incoming, now: string): FixtureBook {
    const files = (item.files ?? []).map((f, n) => ({ ...f, id: `${id}-f${n + 1}`, book_id: id }))
    const prices = (item.prices ?? []).map((p, n) => ({ ...p, id: p.id ?? `${id}-p${n + 1}` }))
    return { ...BLANK, ...item.fields, id, title: item.fields.title as string, created_at: item.createdAt ?? now, updated_at: item.updatedAt ?? now, files, has_file: files.length > 0, price_history: prices }
  }

  /** `include_settings`: settings and provider flags are always present in the mock, so only `update` changes them; dashboards are not restored. */
  function restoreSettings(docs: Record<string, string>, strategy: Strategy, dryRun: boolean): { error: MockResponse } | { counts: Record<string, number> } {
    const parsed = ["settings.json", "provider_settings.json", "dashboards.json"].map((name) => parseDoc(docs, name, fail))
    const broken = parsed.find((p) => "error" in p)
    if (broken) return broken as { error: MockResponse }
    const [settingsDoc, providerRows] = parsed.map((p) => ("value" in p ? p.value : undefined))
    const patch = strategy === "update" ? settingsPatch(settingsDoc) : { ui: {} }
    const changes = strategy === "update" ? providerChanges(providerRows, ctx.providers()) : []
    if (!dryRun) {
      ctx.putSettings(patch)
      for (const [provider, change] of changes) Object.assign(provider, change)
    }
    const settingsCount = Object.keys(patch.ui).length + Number("currency" in patch) + Number("locale" in patch)
    return { counts: { provider_settings: changes.length, settings: settingsCount, dashboards: 0 } }
  }

  /** Owner check, the upload and its form fields; or the response that refuses them. */
  function importInput(req: MockRequest, bools: string[], enums: [string, readonly string[]][]): MockResponse | { file: UploadedFile; fields: Record<string, string>; out: Record<string, string | boolean> } {
    const denied = needAuth(req)
    if (denied) return denied
    const upload = uploadOf(req)
    if (!("kind" in upload)) return upload
    const { errors, out } = formOptions(upload.fields, bools, enums)
    return errors.length ? invalid(errors) : { file: upload.file as UploadedFile, fields: upload.fields, out }
  }

  function importZip(zip: ZipDocs, jsonl: string, out: Record<string, string | boolean>): MockResponse {
    const [strategy, dryRun] = [out.strategy as Strategy, out.dry_run as boolean]
    const settings = out.include_settings ? restoreSettings(zip.docs, strategy, dryRun) : null
    if (settings && "error" in settings) return settings.error
    const result = runImport(parseJsonl(jsonl, new Set(zip.names), fail), dryRun, strategy)
    const covers = countCovers(jsonl)
    if (covers) result.warnings.unshift({ line: 0, message: `${covers} cover image(s) not imported: the mock API keeps no image uploads` })
    return json({ ...result, settings_imported: settings ? settings.counts : null })
  }

  const importArchive = (req: MockRequest): MockResponse => {
    const input = importInput(req, ["dry_run", "include_settings"], [["strategy", STRATEGIES]])
    if ("status" in input) return input
    if (!input.file.archive) return fail(422, "invalid_archive", "The upload is not a valid ZIP archive")
    const checked = checkArchive(input.file.archive, fail)
    return "error" in checked ? checked.error : importZip(input.file.archive, checked.jsonl, input.out)
  }

  const importCsv = (req: MockRequest): MockResponse => {
    const input = importInput(req, ["dry_run"], [["strategy", STRATEGIES], ["source", CSV_SOURCES]])
    if ("status" in input) return input
    try {
      const mapping = parseMapping(input.fields.mapping)
      const text = input.file.text
      if (text === null) return fail(422, "invalid_csv", "The file could not be read as CSV")
      return json(runImport(readCsv(text, input.out.source as CsvSource, mapping), input.out.dry_run as boolean, input.out.strategy as Strategy))
    } catch (error) {
      if (error instanceof CsvProblem) return fail(422, error.code, error.message)
      throw error
    }
  }

  const csvTemplate = (): MockResponse => ({
    status: 200,
    body: encoder.encode(CSV_TEMPLATE),
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": disposition("codex-import-template.csv") },
  })

  return {
    routes: [
      ["POST", /^\/auth\/change-password$/, changePassword],
      ["POST", /^\/export$/, exportPost],
      ["GET", /^\/export$/, exportGet],
      ["POST", /^\/import$/, importArchive],
      ["POST", /^\/import\/csv$/, importCsv],
      ["GET", /^\/import\/csv\/template$/, csvTemplate],
    ] as [string, RegExp, (req: MockRequest, ...groups: string[]) => MockResponse][],
  }
}
