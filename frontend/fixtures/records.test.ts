import { describe, expect, it } from "vitest"
import type { Book, Loan, Quote, Reading } from "../src/lib/api/schemas"
import { FIXTURE_BOOKS } from "./books"
import { createMockApi } from "./mock-api"
import { mirrorOf } from "./records"

const owner = { authed: true }
const visitor = { authed: false }
type Api = ReturnType<typeof createMockApi>
const call = (api: Api, method: string, path: string, body: unknown = null, session = owner, search = "") =>
  api.handle({ method, pathname: `/api/v1${path}`, search: new URLSearchParams(search), body, session })
const book = (api: Api, id: string, session = owner) => call(api, "GET", `/books/${id}`, null, session).json as Book
const code = (res: { json?: unknown }) => (res.json as { error: { code: string } }).error.code

/** A book with no reads, no loans and no quotes (b05 is unread and never lent). */
const BLANK = "b05"

describe("mock book records (mirror docs/design/book-records.md)", () => {
  it("every fixture book's own fields agree with its log", () => {
    const api = createMockApi()
    for (const b of api.books) {
      const shown = book(api, b.id)
      expect({ id: b.id, ...mirrorOf(shown) }).toEqual({ id: b.id, read_status: shown.read_status, started_date: shown.started_date, read_date: shown.read_date, lent_to: shown.lent_to })
      if (!shown.readings.some((r) => r.outcome === "reading")) expect(shown.current_page).toBeNull()
    }
  })

  it("the fixtures show every state: a re-read, an abandoned read, an open and an overdue loan, past loans, quotes, reviews", () => {
    const api = createMockApi()
    const all = api.books.map((b) => book(api, b.id))
    expect(all.some((b) => b.readings.filter((r) => r.outcome === "read").length > 1)).toBe(true)
    expect(all.some((b) => b.readings.some((r) => r.outcome === "abandoned" && r.note))).toBe(true)
    expect(all.some((b) => b.current_page !== null && b.read_status === "reading")).toBe(true)
    const open = all.flatMap((b) => b.loans).filter((l) => l.returned_on === null)
    expect(open.some((l) => l.due_on === null)).toBe(true)
    expect(open.some((l) => l.due_on !== null && l.due_on < new Date().toISOString().slice(0, 10))).toBe(true)
    expect(all.flatMap((b) => b.loans).some((l) => l.returned_on !== null)).toBe(true)
    expect(all.some((b) => b.quotes.length > 1 && b.quotes.some((q) => q.page && q.note))).toBe(true)
    expect(all.filter((b) => b.review).length).toBeGreaterThan(1)
  })

  it("writes are the owner's only (401), unknown books and children are 404", () => {
    const api = createMockApi()
    expect(call(api, "POST", `/books/${BLANK}/readings`, {}, visitor).status).toBe(401)
    expect(call(api, "POST", `/books/${BLANK}/loans`, { borrower: "A" }, visitor).status).toBe(401)
    expect(call(api, "POST", `/books/${BLANK}/quotes`, { text: "x" }, visitor).status).toBe(401)
    expect(code(call(api, "POST", "/books/nope/readings", {}))).toBe("book_not_found")
    expect(code(call(api, "PATCH", `/books/${BLANK}/readings/nope`, {}))).toBe("reading_not_found")
    expect(code(call(api, "DELETE", `/books/${BLANK}/loans/nope`))).toBe("loan_not_found")
    expect(code(call(api, "PATCH", `/books/${BLANK}/quotes/nope`, { text: "x" }))).toBe("quote_not_found")
    const other = book(api, "b01").readings[0]
    expect(code(call(api, "PATCH", `/books/${BLANK}/readings/${other.id}`, {}))).toBe("reading_not_found")
    expect(call(api, "POST", `/books/${BLANK}/quotes`, { text: "x", bogus: 1 }).status).toBe(422)
  })

  it("a past read defaults to read and moves the book's status and dates", () => {
    const api = createMockApi()
    const res = call(api, "POST", `/books/${BLANK}/readings`, { started_on: "2020-01-02", finished_on: "2020-02-03", note: "Winter." })
    expect(res.status).toBe(201)
    expect(res.json).toMatchObject({ outcome: "read", book_id: BLANK, note: "Winter." })
    expect(book(api, BLANK)).toMatchObject({ read_status: "read", started_date: "2020-01-02", read_date: "2020-02-03" })
  })

  it("an undated past read sits where it was logged; the open read is always last", () => {
    const api = createMockApi()
    call(api, "POST", `/books/${BLANK}/readings`, { outcome: "reading" })
    call(api, "POST", `/books/${BLANK}/readings`, { started_on: "2015-03-01", finished_on: "2015-04-01" })
    call(api, "POST", `/books/${BLANK}/readings`, { note: "undated" })
    const b = book(api, BLANK)
    expect(b.readings.map((r) => r.outcome)).toEqual(["read", "read", "reading"])
    expect(b.readings[1].note).toBe("undated")
    expect(b.read_status).toBe("reading")
  })

  it("a re-read: the latest read (by start date) is the one mirrored, whatever order they were added in", () => {
    const api = createMockApi()
    call(api, "POST", `/books/${BLANK}/readings`, { started_on: "2024-05-01", outcome: "reading" })
    call(api, "POST", `/books/${BLANK}/readings`, { started_on: "2015-03-01", finished_on: "2015-04-01" })
    const b = book(api, BLANK)
    expect(b.readings.map((r) => r.started_on)).toEqual(["2015-03-01", "2024-05-01"])
    expect(b).toMatchObject({ read_status: "reading", started_date: "2024-05-01", read_date: null })
  })

  it("refuses a second open read (409), an open read with an end (422) and an end before the start (422)", () => {
    const api = createMockApi()
    expect(call(api, "POST", `/books/${BLANK}/readings`, { outcome: "reading" }).status).toBe(201)
    expect(code(call(api, "POST", `/books/${BLANK}/readings`, { outcome: "reading" }))).toBe("reading_open")
    expect(code(call(api, "POST", `/books/${BLANK}/readings`, { outcome: "reading", finished_on: "2024-01-01" }))).toBe("open_read_finished")
    expect(code(call(api, "POST", `/books/${BLANK}/readings`, { started_on: "2024-02-01", finished_on: "2024-01-01" }))).toBe("invalid_dates")
    expect(call(api, "POST", `/books/${BLANK}/readings`, { outcome: "skimmed" }).status).toBe(422)
  })

  it("closing the open read clears the current page; deleting the last read leaves the book unread", () => {
    const api = createMockApi()
    const open = call(api, "POST", `/books/${BLANK}/readings`, { started_on: "2024-05-01", outcome: "reading" }).json as Reading
    expect(call(api, "PATCH", `/books/${BLANK}`, { current_page: 120 }).status).toBe(200)
    expect(book(api, BLANK).current_page).toBe(120)
    expect(call(api, "PATCH", `/books/${BLANK}/readings/${open.id}`, { outcome: "abandoned", finished_on: "2024-06-01", note: "Stopped on page 120" }).status).toBe(200)
    expect(book(api, BLANK)).toMatchObject({ read_status: "abandoned", current_page: null, read_date: "2024-06-01" })
    expect(call(api, "DELETE", `/books/${BLANK}/readings/${open.id}`).status).toBe(204)
    expect(book(api, BLANK)).toMatchObject({ read_status: "unread", started_date: null, read_date: null })
  })

  it("the old fields still work and become changes to the log", () => {
    const api = createMockApi()
    call(api, "PATCH", `/books/${BLANK}`, { read_status: "reading", started_date: "2024-03-01", current_page: 40 })
    let b = book(api, BLANK)
    expect(b.readings).toHaveLength(1)
    expect(b.readings[0]).toMatchObject({ outcome: "reading", started_on: "2024-03-01" })
    expect(b.current_page).toBe(40)
    call(api, "PATCH", `/books/${BLANK}`, { read_status: "read", read_date: "2024-04-01" })
    b = book(api, BLANK)
    expect(b.readings).toHaveLength(1)
    expect(b.readings[0]).toMatchObject({ outcome: "read", started_on: "2024-03-01", finished_on: "2024-04-01" })
    expect(b.current_page).toBeNull()
    // same status, other dates: the latest read is edited, not a new one
    call(api, "PATCH", `/books/${BLANK}`, { read_date: "2024-04-09" })
    expect(book(api, BLANK).readings.map((r) => r.finished_on)).toEqual(["2024-04-09"])
    // back to unread keeps the finished read, and the book's dates are null while unread
    call(api, "PATCH", `/books/${BLANK}`, { read_status: "unread" })
    b = book(api, BLANK)
    expect(b).toMatchObject({ read_status: "unread", started_date: null, read_date: null })
    expect(b.readings).toHaveLength(1)
    // reading again opens a new read; an open read is always the latest, dated or not
    call(api, "PATCH", `/books/${BLANK}`, { read_status: "reading" })
    expect(book(api, BLANK).readings.map((r) => r.outcome)).toEqual(["read", "reading"])
    expect(book(api, BLANK).read_status).toBe("reading")
    expect(code(call(api, "PATCH", `/books/${BLANK}`, { read_status: "read", started_date: "2024-05-02", read_date: "2024-05-01" }))).toBe("invalid_dates")
  })

  it("a new book's status becomes its first read", () => {
    const api = createMockApi()
    const created = call(api, "POST", "/books", { title: "Fresh", read_status: "read", read_date: "2023-07-01" }).json as Book
    expect(created.readings).toHaveLength(1)
    expect(created).toMatchObject({ read_status: "read", read_date: "2023-07-01" })
  })

  it("lending: one open loan, `lent_to` mirrors it, returned closes it, the old field still works", () => {
    const api = createMockApi()
    const today = new Date().toISOString().slice(0, 10)
    const loan = call(api, "POST", `/books/${BLANK}/loans`, { borrower: "Anna", due_on: "2099-01-01" }).json as Loan
    expect(loan).toMatchObject({ borrower: "Anna", lent_on: today, returned_on: null })
    expect(book(api, BLANK).lent_to).toBe("Anna")
    const again = call(api, "POST", `/books/${BLANK}/loans`, { borrower: "Ben" })
    expect(code(again)).toBe("already_lent")
    expect((again.json as { error: { details: { loan_id: string } } }).error.details.loan_id).toBe(loan.id)
    expect(code(call(api, "POST", `/books/${BLANK}/loans`, { borrower: "Ben", lent_on: "2024-02-01", due_on: "2024-01-01" }))).toBe("invalid_dates")
    expect(call(api, "POST", `/books/${BLANK}/loans`, { borrower: "" }).status).toBe(422)
    expect(call(api, "PATCH", `/books/${BLANK}/loans/${loan.id}`, { returned_on: today }).status).toBe(200)
    expect(book(api, BLANK).lent_to).toBeNull()
    call(api, "PATCH", `/books/${BLANK}`, { lent_to: "Carl" })
    expect(book(api, BLANK).loans.map((l) => [l.borrower, l.returned_on === null])).toEqual([["Anna", false], ["Carl", true]])
    call(api, "PATCH", `/books/${BLANK}`, { lent_to: "Karl" }) // a typo fix renames the open loan
    call(api, "PATCH", `/books/${BLANK}`, { lent_to: null })
    expect(book(api, BLANK).loans.map((l) => [l.borrower, l.returned_on === null])).toEqual([["Anna", false], ["Karl", false]])
    expect(call(api, "PATCH", `/books/${BLANK}/loans/${loan.id}`, { returned_on: null }).status).toBe(200) // nothing else is out
    expect(book(api, BLANK).lent_to).toBe("Anna")
  })

  it("reopening a returned loan while another is open is a conflict", () => {
    const api = createMockApi()
    const first = call(api, "POST", `/books/${BLANK}/loans`, { borrower: "Anna", lent_on: "2024-01-01" }).json as Loan
    call(api, "PATCH", `/books/${BLANK}/loans/${first.id}`, { returned_on: "2024-02-01" })
    call(api, "POST", `/books/${BLANK}/loans`, { borrower: "Ben" })
    expect(code(call(api, "PATCH", `/books/${BLANK}/loans/${first.id}`, { returned_on: null }))).toBe("already_lent")
  })

  it("visitors see reads and quotes without notes, never loans; the on-loan filter and the loan list are refused", () => {
    const api = createMockApi()
    call(api, "POST", `/books/${BLANK}/readings`, { finished_on: "2020-01-01", note: "private" })
    call(api, "POST", `/books/${BLANK}/quotes`, { text: "A line.", page: "12", note: "private" })
    call(api, "POST", `/books/${BLANK}/loans`, { borrower: "Anna" })
    const seen = book(api, BLANK, visitor)
    expect(seen.readings.map((r) => r.note)).toEqual([null])
    expect(seen.quotes.map((q) => [q.text, q.page, q.note])).toEqual([["A line.", "12", null]])
    expect(seen.loans).toEqual([])
    expect(seen.lent_to).toBeNull()
    expect(code(call(api, "GET", "/books", null, visitor, "on_loan=true"))).toBe("owner_only")
    expect(call(api, "GET", "/loans", null, visitor).status).toBe(401)
    expect((call(api, "GET", "/quotes", null, visitor, `book_id=${BLANK}`).json as { items: Quote[] }).items.map((q) => q.note)).toEqual([null])
  })

  it("filters the collection by loan and lists loans open first, overdue first among them", () => {
    const api = createMockApi()
    const onLoan = (call(api, "GET", "/books", null, owner, "on_loan=true").json as { items: { id: string }[] }).items.map((b) => b.id)
    const shelved = (call(api, "GET", "/books", null, owner, "on_loan=false").json as { total: number }).total
    expect(onLoan.length).toBeGreaterThan(1)
    expect(onLoan.length + shelved).toBe(api.books.length)
    const loans = (call(api, "GET", "/loans").json as { items: (Loan & { book: { id: string; title: string } })[]; total: number }).items
    const today = new Date().toISOString().slice(0, 10)
    const openOnes = loans.filter((l) => l.returned_on === null)
    expect(loans.slice(0, openOnes.length)).toEqual(openOnes)
    expect(openOnes[0].due_on !== null && openOnes[0].due_on < today).toBe(true)
    expect(loans[0].book.title).toBeTruthy()
    const closed = (call(api, "GET", "/loans", null, owner, "open=false").json as { items: Loan[] }).items
    expect(closed.every((l) => l.returned_on !== null)).toBe(true)
    expect(closed.map((l) => l.returned_on)).toEqual([...closed.map((l) => l.returned_on)].sort().reverse())
  })

  it("quotes: added, edited (text never null), searched ignoring case and accents, deleted", () => {
    const api = createMockApi()
    const quote = call(api, "POST", `/books/${BLANK}/quotes`, { text: "Le cœur a ses raisons", page: "xii" }).json as Quote
    expect(call(api, "POST", `/books/${BLANK}/quotes`, { text: "" }).status).toBe(422)
    expect(call(api, "POST", `/books/${BLANK}/quotes`, { text: "x", page: "123456789012345678901" }).status).toBe(422)
    expect(call(api, "PATCH", `/books/${BLANK}/quotes/${quote.id}`, { text: null }).status).toBe(422)
    expect((call(api, "PATCH", `/books/${BLANK}/quotes/${quote.id}`, { note: "Pascal, really" }).json as Quote).note).toBe("Pascal, really")
    const found = (call(api, "GET", "/quotes", null, owner, "q=COEUR  raisons").json as { items: Quote[]; limit: number; offset: number }).items
    expect(found.map((q) => q.id)).toEqual([quote.id])
    expect((call(api, "GET", "/quotes", null, owner, "q=coeur+sentiments").json as { items: Quote[] }).items).toEqual([])
    expect(call(api, "DELETE", `/books/${BLANK}/quotes/${quote.id}`).status).toBe(204)
    expect(book(api, BLANK).quotes).toEqual([])
  })

  it("hands out deterministic ids through newId", () => {
    let n = 0
    const api = createMockApi({ newId: (kind) => `${kind}-${++n}` })
    const r = call(api, "POST", `/books/${BLANK}/readings`, {}).json as Reading
    const l = call(api, "POST", `/books/${BLANK}/loans`, { borrower: "A" }).json as Loan
    expect([r.id, l.id]).toEqual(["reading-1", "loan-2"])
  })

  it("keeps the fixture books untouched between mock instances", () => {
    const api = createMockApi()
    call(api, "POST", `/books/${BLANK}/quotes`, { text: "x" })
    expect(FIXTURE_BOOKS.find((b) => b.id === BLANK)?.quotes).toEqual([])
    expect(book(createMockApi(), BLANK).quotes).toEqual([])
  })
})
