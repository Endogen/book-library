/**
 * Mock of a book's reading log, loans and quotes (docs/design/book-records.md), with the backend's rules: owner-only
 * writes (401), one open read and one open loan per book (409 `reading_open` / `already_lent`), dates in order (422
 * `invalid_dates`), an open read has no end (422 `open_read_finished`), the book's `read_status` / `started_date` /
 * `read_date` / `current_page` / `lent_to` mirror the log, and writing those old fields becomes a change to the log.
 *
 * Children are never changed in place: a book's arrays are replaced, so the shared fixture books stay as they are.
 */
import type { Book, Loan, Quote, Reading, ReadingOutcome } from "../src/lib/api/schemas"
import { READING_OUTCOMES } from "../src/lib/api/schemas/records.ts"
import type { MockRequest, MockResponse } from "./mock-api.ts"

export type RecordKind = "reading" | "loan" | "quote"
type Fail = (status: number, code: string, message: string, details?: unknown) => MockResponse
type Body = Record<string, unknown>

export interface RecordsDeps {
  json: (data: unknown, status?: number) => MockResponse
  fail: Fail
  needAuth: (req: MockRequest) => MockResponse | null
  books: () => Book[]
  newId: (kind: RecordKind) => string
  /** `YYYY-MM-DD` the server calls today (lending defaults, overdue). */
  today?: () => string
}

export const isoToday = () => new Date().toISOString().slice(0, 10)

/* ------------------------------------------------------------------ order */

const nullsFirst = (a: string | null, b: string | null) => (a === b ? 0 : a === null ? -1 : b === null ? 1 : a < b ? -1 : 1)
const byCreated = (a: { created_at: string }, b: { created_at: string }) => nullsFirst(a.created_at, b.created_at)

/** The day a read sorts by: its start, else its end, else the day it was entered (an undated read sits where it was logged). */
const readingDay = (r: Reading) => r.started_on ?? r.finished_on ?? r.created_at.slice(0, 10)
const isOpen = (r: Reading) => Number(r.outcome === "reading")

/** The open read last (it is the current one); the others oldest first by `readingDay`, then `created_at`. The last is the latest read. */
export const sortReadings = (rows: readonly Reading[]) => [...rows].sort((a, b) => isOpen(a) - isOpen(b) || nullsFirst(readingDay(a), readingDay(b)) || byCreated(a, b))
/** Oldest first by `lent_on` (nulls first), then `created_at`. */
export const sortLoans = (rows: readonly Loan[]) => [...rows].sort((a, b) => nullsFirst(a.lent_on, b.lent_on) || byCreated(a, b))
export const sortQuotes = (rows: readonly Quote[]) => [...rows].sort(byCreated)

export const latestReading = (rows: readonly Reading[]): Reading | null => sortReadings(rows).at(-1) ?? null
const openRead = (book: Pick<Book, "readings">) => book.readings.find((r) => r.outcome === "reading") ?? null
const openLoan = (book: Pick<Book, "loans">) => book.loans.find((l) => l.returned_on === null) ?? null

/** What the book's own fields must say, given its log. */
export function mirrorOf(book: Pick<Book, "readings" | "loans">) {
  const latest = latestReading(book.readings)
  return {
    read_status: latest?.outcome ?? ("unread" as const),
    started_date: latest?.started_on ?? null,
    read_date: latest?.finished_on ?? null,
    lent_to: openLoan(book)?.borrower ?? null,
  }
}

/**
 * Re-derives the fields that mirror the reads (and drops the bookmark when no read is open). `keepUnread`: the owner
 * put the book back on the to-read pile, the one way a book is `unread` with finished reads.
 */
export function syncReads(book: Book, keepUnread = false): void {
  const mirror = mirrorOf(book)
  // While unread the dates are null too (the finished reads stay in the log).
  Object.assign(book, keepUnread ? { read_status: "unread", started_date: null, read_date: null } : { read_status: mirror.read_status, started_date: mirror.started_date, read_date: mirror.read_date })
  if (!openRead(book)) book.current_page = null
}

export function syncLoans(book: Book): void {
  book.lent_to = openLoan(book)?.borrower ?? null
}

export function syncMirror(book: Book): void {
  syncReads(book)
  syncLoans(book)
}

/* ---------------------------------------------------------- seeding (old data) */

/**
 * A book that has a status or a borrower but no log yet (generated books, imports from an older writer) gets one built
 * from its own fields, like the backend's migration: deterministic ids, nothing invented beyond what the fields say.
 */
function seededReads(book: Book, stamp: string): Reading[] {
  const status = book.read_status ?? "unread"
  if (book.readings.length > 0 || status === "unread") return sortReadings(book.readings)
  return [{ id: `${book.id}-read-1`, book_id: book.id, started_on: book.started_date, finished_on: status === "reading" ? null : book.read_date, outcome: status, note: null, created_at: stamp, updated_at: stamp }]
}

function seededLoans(book: Book, stamp: string): Loan[] {
  if (book.loans.length > 0 || !book.lent_to) return sortLoans(book.loans)
  return [{ id: `${book.id}-loan-1`, book_id: book.id, borrower: book.lent_to, lent_on: null, due_on: null, returned_on: null, note: null, created_at: stamp, updated_at: stamp }]
}

export function withLog<T extends Book>(book: T): T {
  const stamp = book.created_at ?? "2024-01-01T00:00:00Z"
  const full: T = { ...book, readings: book.readings ?? [], loans: book.loans ?? [], quotes: sortQuotes(book.quotes ?? []), review: book.review ?? null, current_page: book.current_page ?? null }
  const out: T = { ...full, readings: seededReads(full, stamp), loans: seededLoans(full, stamp) }
  syncReads(out, (book.read_status ?? "unread") === "unread")
  syncLoans(out)
  return out
}

/** The book as a visitor may see it: reads and quotes without notes, no loans (`lent_to` is redacted with the other private fields). */
export function redactRecords(out: Record<string, unknown>): void {
  if (Array.isArray(out.readings)) out.readings = (out.readings as Reading[]).map((r) => ({ ...r, note: null }))
  if (Array.isArray(out.quotes)) out.quotes = (out.quotes as Quote[]).map((q) => ({ ...q, note: null }))
  if ("loans" in out) out.loans = []
}

/* -------------------------------------------------------------- validation */

const validation = (fail: Fail, field: string, message: string, type = "value_error") => fail(422, "validation_error", "The request body is not valid", { errors: [{ loc: ["body", field], message, type }] })
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
const inOrder = (from: string | null, to: string | null) => !from || !to || to >= from

/** `extra="forbid"`, then each field's own type; null where the field may be null. */
function bodyProblem(fail: Fail, body: Body, spec: Record<string, (v: unknown) => string | null>): MockResponse | null {
  const stray = Object.keys(body).find((k) => !(k in spec))
  if (stray) return validation(fail, stray, "Extra inputs are not permitted", "extra_forbidden")
  for (const [field, check] of Object.entries(spec)) {
    const message = field in body ? check(body[field]) : null
    if (message) return validation(fail, field, message)
  }
  return null
}

const date = (v: unknown) => (v === null || (typeof v === "string" && ISO_DAY.test(v)) ? null : "Input should be a valid date")
const text = (max: number, nullable = true) => (v: unknown) => {
  if (v === null) return nullable ? null : "Input should be a valid string"
  if (typeof v !== "string") return "Input should be a valid string"
  if (!nullable && v.trim().length === 0) return "String should have at least 1 character"
  return v.length > max ? `String should have at most ${max} characters` : null
}
const outcome = (v: unknown) => ((READING_OUTCOMES as readonly unknown[]).includes(v) ? null : "Input should be 'reading', 'read' or 'abandoned'")

const READING_SPEC = { started_on: date, finished_on: date, outcome, note: text(20000) }
const LOAN_SPEC = { borrower: text(200, false), lent_on: date, due_on: date, returned_on: date, note: text(20000) }
const QUOTE_SPEC = { text: text(5000, false), page: text(20), note: text(20000) }

function readingConflict(fail: Fail, book: Book, r: Pick<Reading, "id" | "outcome" | "started_on" | "finished_on">): MockResponse | null {
  if (!inOrder(r.started_on, r.finished_on)) return fail(422, "invalid_dates", "A read cannot finish before it started")
  if (r.outcome !== "reading") return null
  if (r.finished_on) return fail(422, "open_read_finished", "A read in progress has no finish date: give it an outcome to close it")
  const open = openRead(book)
  return open && open.id !== r.id ? fail(409, "reading_open", "This book is already being read: finish or abandon that read first", { reading_id: open.id }) : null
}

function loanConflict(fail: Fail, book: Book, l: Pick<Loan, "id" | "lent_on" | "due_on" | "returned_on">): MockResponse | null {
  if (!inOrder(l.lent_on, l.due_on) || !inOrder(l.lent_on, l.returned_on)) return fail(422, "invalid_dates", "A loan cannot be due or returned before it was lent")
  const open = l.returned_on === null ? openLoan(book) : null
  return open && open.id !== l.id ? fail(409, "already_lent", `This book is already lent to ${open.borrower}`, { loan_id: open.id }) : null
}

/* ------------------------------------------------- the old fields, as log edits */

const READ_FIELDS = ["read_status", "started_date", "read_date", "current_page"] as const
const given = (body: Body, key: string) => (key in body ? (body[key] as string | null) : undefined)
const defined = <T extends object>(patch: T): Partial<T> => Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<T>
const replace = <T extends { id: string }>(rows: readonly T[], target: T, patch: Partial<T>) => rows.map((r) => (r.id === target.id ? { ...r, ...patch } : r))

interface Ctx {
  now: string
  newId: (kind: RecordKind) => string
}

function freshReading(book: Book, ctx: Ctx, fields: Pick<Reading, "outcome" | "started_on" | "finished_on">): Reading {
  return { id: ctx.newId("reading"), book_id: book.id, note: null, created_at: ctx.now, updated_at: ctx.now, ...fields }
}

/** `read` / `abandoned`: close the open read, else edit the latest when the status stays, else log a new read. */
function closingReads(book: Book, body: Body, status: Exclude<ReadingOutcome, "reading">, ctx: Ctx): Reading[] {
  const dates = defined({ started_on: given(body, "started_date"), finished_on: given(body, "read_date") })
  const open = openRead(book)
  if (open) return replace(book.readings, open, { ...dates, outcome: status, updated_at: ctx.now })
  const latest = latestReading(book.readings)
  const unchanged = body.read_status === undefined || body.read_status === book.read_status
  if (unchanged && latest) return replace(book.readings, latest, { ...dates, updated_at: ctx.now })
  return [...book.readings, freshReading(book, ctx, { outcome: status, started_on: dates.started_on ?? null, finished_on: dates.finished_on ?? null })]
}

function readsAfter(book: Book, body: Body, ctx: Ctx): Reading[] {
  const status = (body.read_status ?? book.read_status ?? "unread") as Book["read_status"] & string
  const open = openRead(book)
  if (status === "unread") return open ? book.readings.filter((r) => r.id !== open.id) : book.readings
  if (status !== "reading") return closingReads(book, body, status, ctx)
  const started = given(body, "started_date")
  if (open) return started === undefined ? book.readings : replace(book.readings, open, { started_on: started, updated_at: ctx.now })
  return [...book.readings, freshReading(book, ctx, { outcome: "reading", started_on: started ?? null, finished_on: null })]
}

function loansAfter(book: Book, lentTo: unknown, today: string, ctx: Ctx): Loan[] {
  const name = typeof lentTo === "string" ? lentTo.trim() || null : null
  const open = openLoan(book)
  if (name && !open) return [...book.loans, { id: ctx.newId("loan"), book_id: book.id, borrower: name, lent_on: today, due_on: null, returned_on: null, note: null, created_at: ctx.now, updated_at: ctx.now }]
  if (name && open && open.borrower !== name) return replace(book.loans, open, { borrower: name, updated_at: ctx.now })
  if (!name && open) return replace(book.loans, open, { returned_on: today, updated_at: ctx.now })
  return book.loans
}

const pageProblem = (v: unknown) => (v === null || v === undefined || (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100000) ? null : "Input should be a whole number between 0 and 100000")

/** The part of the book's rules that the records own: the read status, its dates, the page and the borrower. */
export function createBookWrites(deps: Pick<RecordsDeps, "fail" | "newId" | "today">) {
  const today = deps.today ?? isoToday
  return {
    /** Checks and applies a `BookCreate` / `BookUpdate` body's log fields; the caller assigns the rest. Nothing changes on failure. */
    apply(book: Book, body: Body): MockResponse | null {
      const page = pageProblem(body.current_page)
      if (page) return validation(deps.fail, "current_page", page)
      const ctx = { now: new Date().toISOString(), newId: deps.newId }
      const touchesReads = READ_FIELDS.some((k) => k in body)
      const readings = touchesReads ? sortReadings(readsAfter(book, body, ctx)) : book.readings
      if (readings.some((r) => !inOrder(r.started_on, r.finished_on))) return deps.fail(422, "invalid_dates", "A read cannot finish before it started")
      if (touchesReads) {
        book.readings = readings
        if ("current_page" in body && openRead(book)) book.current_page = body.current_page as number | null
        syncReads(book, body.read_status === "unread")
      }
      if ("lent_to" in body) {
        book.loans = sortLoans(loansAfter(book, body.lent_to, today(), ctx))
        syncLoans(book)
      }
      return null
    },
  }
}

/* ------------------------------------------------------------------ routes */

const LIGATURES: Record<string, string> = { œ: "oe", æ: "ae", ß: "ss" }
/** Case and accents ignored, like the backend's `unaccent(lower(...))`. */
const fold = (s: string) => s.toLowerCase().replace(/[œæß]/g, (c) => LIGATURES[c]).normalize("NFKD").replace(/\p{M}/gu, "")
const bookRef = (b: Book) => ({ id: b.id, title: b.title, authors: b.authors, cover_image_id: b.cover_image_id })
const paging = (sp: URLSearchParams) => {
  const limit = Math.min(500, Math.max(1, Number(sp.get("limit") ?? 50) || 50))
  return { limit, offset: Math.max(0, Number(sp.get("offset") ?? 0) || 0) }
}

/** Open first; among them overdue first, then lent longest ago; then the returned ones, newest returned first. */
function loanOrder(today: string) {
  const overdue = (l: Loan) => l.due_on !== null && l.due_on < today
  return (a: Loan, b: Loan): number => {
    const openness = Number(a.returned_on !== null) - Number(b.returned_on !== null)
    if (openness) return openness
    if (a.returned_on !== null && b.returned_on !== null) return nullsFirst(b.returned_on, a.returned_on) || byCreated(b, a)
    return Number(overdue(b)) - Number(overdue(a)) || nullsFirst(a.lent_on, b.lent_on) || byCreated(a, b)
  }
}

export function createRecordRoutes(deps: RecordsDeps) {
  const { json, fail, needAuth } = deps
  const today = deps.today ?? isoToday
  const findBook = (id: string) => deps.books().find((b) => b.id === id)
  const bookMissing = () => fail(404, "book_not_found", "No such book in your collection.")
  const stamp = () => new Date().toISOString()

  type Handler = (req: MockRequest, book: Book, childId: string) => MockResponse
  /** Owner check, then the book (404), then the handler. */
  const owned =
    (handler: Handler) =>
    (req: MockRequest, bookId: string, childId = ""): MockResponse => {
      const denied = needAuth(req)
      if (denied) return denied
      const book = findBook(bookId)
      return book ? handler(req, book, childId) : bookMissing()
    }
  const bodyOf = (req: MockRequest) => (req.body ?? {}) as Body

  /* readings */
  const addReading: Handler = (req, book) => {
    const body = bodyOf(req)
    const invalid = bodyProblem(fail, body, READING_SPEC)
    if (invalid) return invalid
    const now = stamp()
    const reading: Reading = { id: "", book_id: book.id, started_on: null, finished_on: null, outcome: "read", note: null, created_at: now, updated_at: now, ...(body as Partial<Reading>) }
    const conflict = readingConflict(fail, book, reading)
    if (conflict) return conflict
    reading.id = deps.newId("reading")
    book.readings = sortReadings([...book.readings, reading])
    syncReads(book)
    return json(reading, 201)
  }
  const patchReading: Handler = (req, book, id) => {
    const current = book.readings.find((r) => r.id === id)
    if (!current) return fail(404, "reading_not_found", "No such read of this book.")
    const body = bodyOf(req)
    const invalid = bodyProblem(fail, body, READING_SPEC) ?? (body.outcome === null ? validation(fail, "outcome", "Input should be 'reading', 'read' or 'abandoned'") : null)
    if (invalid) return invalid
    const next: Reading = { ...current, ...(body as Partial<Reading>), updated_at: stamp() }
    const conflict = readingConflict(fail, book, next)
    if (conflict) return conflict
    book.readings = sortReadings(replace(book.readings, current, next))
    syncReads(book)
    return json(next)
  }
  const removeReading: Handler = (_req, book, id) => {
    if (!book.readings.some((r) => r.id === id)) return fail(404, "reading_not_found", "No such read of this book.")
    book.readings = book.readings.filter((r) => r.id !== id)
    syncReads(book)
    return { status: 204 }
  }

  /* loans */
  const addLoan: Handler = (req, book) => {
    const body = bodyOf(req)
    const invalid = bodyProblem(fail, body, { ...LOAN_SPEC, returned_on: () => "Extra inputs are not permitted" }) ?? (typeof body.borrower === "string" ? null : validation(fail, "borrower", "Field required", "missing"))
    if (invalid) return invalid
    const now = stamp()
    const loan: Loan = { id: "", book_id: book.id, lent_on: today(), due_on: null, returned_on: null, note: null, created_at: now, updated_at: now, ...(body as Partial<Loan>), borrower: (body.borrower as string).trim() }
    const conflict = loanConflict(fail, book, loan)
    if (conflict) return conflict
    loan.id = deps.newId("loan")
    book.loans = sortLoans([...book.loans, loan])
    syncLoans(book)
    return json(loan, 201)
  }
  const patchLoan: Handler = (req, book, id) => {
    const current = book.loans.find((l) => l.id === id)
    if (!current) return fail(404, "loan_not_found", "No such loan of this book.")
    const body = bodyOf(req)
    const invalid = bodyProblem(fail, body, LOAN_SPEC)
    if (invalid) return invalid
    const next: Loan = { ...current, ...(body as Partial<Loan>), updated_at: stamp() }
    if (typeof body.borrower === "string") next.borrower = body.borrower.trim()
    const conflict = loanConflict(fail, book, next)
    if (conflict) return conflict
    book.loans = sortLoans(replace(book.loans, current, next))
    syncLoans(book)
    return json(next)
  }
  const removeLoan: Handler = (_req, book, id) => {
    if (!book.loans.some((l) => l.id === id)) return fail(404, "loan_not_found", "No such loan of this book.")
    book.loans = book.loans.filter((l) => l.id !== id)
    syncLoans(book)
    return { status: 204 }
  }

  /* quotes */
  const addQuote: Handler = (req, book) => {
    const body = bodyOf(req)
    const invalid = bodyProblem(fail, body, QUOTE_SPEC) ?? (typeof body.text === "string" ? null : validation(fail, "text", "Field required", "missing"))
    if (invalid) return invalid
    const now = stamp()
    const quote: Quote = { id: deps.newId("quote"), book_id: book.id, page: null, note: null, created_at: now, updated_at: now, ...(body as Partial<Quote>), text: body.text as string }
    book.quotes = sortQuotes([...book.quotes, quote])
    return json(quote, 201)
  }
  const patchQuote: Handler = (req, book, id) => {
    const current = book.quotes.find((q) => q.id === id)
    if (!current) return fail(404, "quote_not_found", "No such quote in this book.")
    const body = bodyOf(req)
    const invalid = bodyProblem(fail, body, QUOTE_SPEC)
    if (invalid) return invalid
    const next: Quote = { ...current, ...(body as Partial<Quote>), updated_at: stamp() }
    book.quotes = replace(book.quotes, current, next)
    return json(next)
  }
  const removeQuote: Handler = (_req, book, id) => {
    if (!book.quotes.some((q) => q.id === id)) return fail(404, "quote_not_found", "No such quote in this book.")
    book.quotes = book.quotes.filter((q) => q.id !== id)
    return { status: 204 }
  }

  /* cross-book lists */
  const listLoans = (req: MockRequest): MockResponse => {
    const denied = needAuth(req)
    if (denied) return denied
    const open = req.search.get("open")
    const rows = deps
      .books()
      .flatMap((b) => b.loans.map((l) => ({ ...l, book: bookRef(b) })))
      .filter((l) => open === null || (open === "true") === (l.returned_on === null))
      .sort(loanOrder(today()))
    const { limit, offset } = paging(req.search)
    return json({ items: rows.slice(offset, offset + limit), total: rows.length, limit, offset })
  }
  const listQuotes = (req: MockRequest): MockResponse => {
    const words = fold(req.search.get("q") ?? "").split(/\s+/).filter(Boolean)
    const bookId = req.search.get("book_id")
    const rows = deps
      .books()
      .filter((b) => !bookId || b.id === bookId)
      .flatMap((b) => b.quotes.map((quote) => ({ ...quote, note: req.session.authed ? quote.note : null, book: bookRef(b) })))
      .filter((quote) => words.every((word) => fold(quote.text).includes(word)))
      .sort((a, b) => byCreated(b, a))
    const { limit, offset } = paging(req.search)
    return json({ items: rows.slice(offset, offset + limit), total: rows.length, limit, offset })
  }

  type Route = [method: string, pattern: RegExp, handler: (req: MockRequest, ...groups: string[]) => MockResponse]
  const routes: Route[] = [
    ["POST", /^\/books\/([^/]+)\/readings$/, owned(addReading)],
    ["PATCH", /^\/books\/([^/]+)\/readings\/([^/]+)$/, owned(patchReading)],
    ["DELETE", /^\/books\/([^/]+)\/readings\/([^/]+)$/, owned(removeReading)],
    ["POST", /^\/books\/([^/]+)\/loans$/, owned(addLoan)],
    ["PATCH", /^\/books\/([^/]+)\/loans\/([^/]+)$/, owned(patchLoan)],
    ["DELETE", /^\/books\/([^/]+)\/loans\/([^/]+)$/, owned(removeLoan)],
    ["POST", /^\/books\/([^/]+)\/quotes$/, owned(addQuote)],
    ["PATCH", /^\/books\/([^/]+)\/quotes\/([^/]+)$/, owned(patchQuote)],
    ["DELETE", /^\/books\/([^/]+)\/quotes\/([^/]+)$/, owned(removeQuote)],
    ["GET", /^\/loans$/, listLoans],
    ["GET", /^\/quotes$/, listQuotes],
  ]
  return { routes }
}
