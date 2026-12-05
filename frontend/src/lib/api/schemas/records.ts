import { z } from "zod"
import { nullableString, pageSchema } from "./common"

/**
 * The book's records (docs/design/book-records.md): every read, every loan and the quotes. The book's own
 * `read_status`, `started_date`, `read_date`, `current_page` and `lent_to` mirror them; the server keeps them in step.
 */
export const READING_OUTCOMES = ["reading", "read", "abandoned"] as const
export const readingOutcomeSchema = z.enum(READING_OUTCOMES)
export type ReadingOutcome = z.infer<typeof readingOutcomeSchema>

/**
 * One read of a book: past, abandoned or open (`outcome = reading`, no `finished_on`). `note` is null for visitors.
 * Order: the open read last; the others by `coalesce(started_on, finished_on, created_at)`, then `created_at`.
 */
export const readingSchema = z.object({
  id: z.string(),
  book_id: z.string(),
  started_on: nullableString,
  finished_on: nullableString,
  outcome: readingOutcomeSchema,
  note: nullableString,
  created_at: z.string(),
  updated_at: z.string(),
})
export type Reading = z.infer<typeof readingSchema>

/** Who has (or had) the book. Open while `returned_on` is null. Owner only: visitors get no loans. */
export const loanSchema = z.object({
  id: z.string(),
  book_id: z.string(),
  borrower: z.string(),
  lent_on: nullableString,
  due_on: nullableString,
  returned_on: nullableString,
  note: nullableString,
  created_at: z.string(),
  updated_at: z.string(),
})
export type Loan = z.infer<typeof loanSchema>

/** A passage from the book. `page` is text ("42", "xii", "42-43"); `note` is null for visitors. */
export const quoteSchema = z.object({
  id: z.string(),
  book_id: z.string(),
  text: z.string(),
  page: nullableString,
  note: nullableString,
  created_at: z.string(),
  updated_at: z.string(),
})
export type Quote = z.infer<typeof quoteSchema>

/** The few book fields the cross-book lists (`GET /loans`, `GET /quotes`) carry with each row. */
export const recordBookSchema = z.object({
  id: z.string(),
  title: z.string(),
  authors: z.array(z.string()).default([]),
  cover_image_id: nullableString,
})
export type RecordBook = z.infer<typeof recordBookSchema>

export const loanWithBookSchema = loanSchema.extend({ book: recordBookSchema })
export type LoanWithBook = z.infer<typeof loanWithBookSchema>
export const quoteWithBookSchema = quoteSchema.extend({ book: recordBookSchema })
export type QuoteWithBook = z.infer<typeof quoteWithBookSchema>

/** `GET /loans` (owner only): open first, overdue first among them; then the returned ones, newest first. */
export const loanPageSchema = pageSchema(loanWithBookSchema)
export type LoanPage = z.infer<typeof loanPageSchema>
/** `GET /quotes` (public; notes null for visitors), newest first; every word of `q` must appear in the text. */
export const quotePageSchema = pageSchema(quoteWithBookSchema)
export type QuotePage = z.infer<typeof quotePageSchema>

/** Request bodies (the backend forbids any other key). Dates are `YYYY-MM-DD`. */
export interface ReadingInput {
  started_on?: string | null
  finished_on?: string | null
  /** Defaults to `read` on the server. */
  outcome?: ReadingOutcome
  note?: string | null
}
export type ReadingPatch = ReadingInput

export interface LoanInput {
  borrower: string
  /** Defaults to today on the server. */
  lent_on?: string | null
  due_on?: string | null
  note?: string | null
}
export type LoanPatch = Partial<LoanInput> & { returned_on?: string | null }

export interface QuoteInput {
  text: string
  page?: string | null
  note?: string | null
}
export type QuotePatch = Partial<QuoteInput>
