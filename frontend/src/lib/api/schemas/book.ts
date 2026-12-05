import { z } from "zod"
import {
  availabilitySchema,
  bindingSchema,
  conditionSchema,
  fileKindSchema,
  nullableDecimal,
  nullableInt,
  nullableString,
  pageSchema,
  raritySchema,
  readStatusSchema,
  stringList,
} from "./common"
import { loanSchema, quoteSchema, readingSchema } from "./records"

export const dimensionsSchema = z
  .object({
    height_mm: z.number().nullable().default(null),
    width_mm: z.number().nullable().default(null),
    thickness_mm: z.number().nullable().default(null),
  })
  .nullable()
  .default(null)

/** Row shape returned by list endpoints (`GET /books`, drill-down). */
export const bookSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: nullableString,
  authors: stringList,
  barcode: nullableString,
  cover_image_id: nullableString,
  spine_color: nullableString,
  spine_image_id: nullableString,
  dimensions: dimensionsSchema,
  page_count: nullableInt,
  rating: nullableDecimal,
  rarity: raritySchema.nullable().default(null),
  tags: stringList,
  categories: stringList,
  read_status: readStatusSchema.nullable().default(null),
  has_file: z.boolean().default(false),
  published_date: nullableString,
  binding: bindingSchema.nullable().default(null),
  /** The list endpoint also carries the scalars views and list columns need without a request per book. */
  series_name: nullableString,
  series_index: nullableDecimal,
  created_at: nullableString,
  publisher: nullableString,
  language: nullableString,
  condition: conditionSchema.nullable().default(null),
  is_signed: z.boolean().default(false),
  is_first_edition: z.boolean().default(false),
  buy_price: nullableDecimal,
  buy_currency: nullableString,
  live_price: nullableDecimal,
  live_currency: nullableString,
  /** Reading position of the open read (null when none is open). Public. */
  current_page: nullableInt,
})
export type BookSummary = z.infer<typeof bookSummarySchema>

export const bookFileMetaSchema = z.object({
  id: z.string(),
  book_id: z.string().optional(),
  kind: fileKindSchema,
  filename: z.string(),
  mime: z.string().nullable().default(null),
  size_bytes: z.number().int().default(0),
  sha256: nullableString,
  /** Extracted text is stored (search and the reader use it). */
  has_text: z.boolean().default(false),
  created_at: nullableString,
})
export type BookFileMeta = z.infer<typeof bookFileMetaSchema>

export const pricePointSchema = z.object({
  id: z.string().optional(),
  price: nullableDecimal,
  currency: nullableString,
  availability: availabilitySchema.nullable().default(null),
  source: nullableString,
  checked_at: z.string(),
})
export type PricePoint = z.infer<typeof pricePointSchema>

/** Full book (`GET /books/{id}`). */
export const bookSchema = bookSummarySchema.extend({
  isbn10: nullableString,
  summary: nullableString,
  edition: nullableString,
  buy_date: nullableString,
  bought_at: nullableString,
  started_date: nullableString,
  read_date: nullableString,
  location: nullableString,
  lent_to: nullableString,
  notes: nullableString,
  /** What the owner thought of the book. Public, like the rating (`notes` stay private). */
  review: nullableString,
  live_availability: availabilitySchema.nullable().default(null),
  live_source: nullableString,
  live_url: nullableString,
  live_checked_at: nullableString,
  metadata_source: nullableString,
  updated_at: nullableString,
  files: z.array(bookFileMetaSchema).default([]),
  price_history: z.array(pricePointSchema).default([]),
  /** Every read, oldest first; the latest one is what `read_status` / `started_date` / `read_date` mirror. */
  readings: z.array(readingSchema).default([]),
  /** Oldest first; always empty for visitors. The open one is what `lent_to` mirrors. */
  loans: z.array(loanSchema).default([]),
  /** Oldest first. */
  quotes: z.array(quoteSchema).default([]),
})
export type Book = z.infer<typeof bookSchema>

export const bookPageSchema = pageSchema(bookSummarySchema)
export type BookPage = z.infer<typeof bookPageSchema>

/** `GET /books/ids`: every id matching the same filters as `GET /books`, in the same order. */
export const bookIdsSchema = z.object({ ids: z.array(z.string()), total: z.number().int() })
export type BookIds = z.infer<typeof bookIdsSchema>

/** `POST /books/bulk/tags` (one transaction). `changed + unchanged` books were found; `missing` were not. */
export const bulkTagResultSchema = z.object({ changed: z.number().int(), unchanged: z.number().int(), missing: z.array(z.string()) })
export type BulkTagResult = z.infer<typeof bulkTagResultSchema>

/** `POST /books/bulk/delete` (one transaction); unknown ids come back in `missing`. */
export const bulkDeleteResultSchema = z.object({ deleted: z.number().int(), missing: z.array(z.string()) })
export type BulkDeleteResult = z.infer<typeof bulkDeleteResultSchema>

/** Writable fields for POST /books and PATCH /books/{id} (the backend's `BookCreate`, which rejects any other field). Only `title` is required on create. */
export const bookInputSchema = bookSchema
  .omit({
    id: true,
    has_file: true,
    created_at: true,
    updated_at: true,
    files: true,
    price_history: true,
    readings: true,
    loans: true,
    quotes: true,
    live_price: true,
    live_currency: true,
    live_availability: true,
    live_source: true,
    live_url: true,
    live_checked_at: true,
  })
  .partial()
  .extend({ title: z.string().min(1, "Title is required") })
export type BookInput = z.input<typeof bookInputSchema>
export type BookPatch = Partial<BookInput>

export const imageUploadSchema = z.object({ id: z.string(), width: z.number().optional(), height: z.number().optional() })
export type ImageUpload = z.infer<typeof imageUploadSchema>

/** A facet row: `{value, count}` (tolerates `name` / `label` keys from the backend). */
export const facetEntrySchema = z
  .object({ value: z.string().optional(), name: z.string().optional(), label: z.string().optional(), count: z.number().int().default(0) })
  .transform((f) => ({ value: f.value ?? f.name ?? f.label ?? "", count: f.count }))
  .pipe(z.object({ value: z.string().min(1), count: z.number() }))
export type FacetEntry = z.infer<typeof facetEntrySchema>

const facetList = z.array(facetEntrySchema).default([])
export const facetsSchema = z.object({
  tags: facetList,
  categories: facetList,
  authors: facetList,
  languages: facetList,
  publishers: facetList,
})
export type Facets = z.infer<typeof facetsSchema>

const liveBlockSchema = z.object({
  live_price: nullableDecimal,
  live_currency: nullableString,
  live_availability: availabilitySchema.nullable().default(null),
  live_source: nullableString,
  live_url: nullableString,
  live_checked_at: nullableString,
})
export type LiveBlock = z.infer<typeof liveBlockSchema>

/** `POST /books/{id}/live/refresh`: the book's updated live block, plus who answered, who had nothing, who failed. */
export const liveRefreshSchema = z.object({
  live: liveBlockSchema,
  answered: z.array(z.object({ provider: z.string(), price: z.number().nullable().default(null), currency: nullableString, availability: nullableString, url: nullableString })).default([]),
  no_data: z.array(z.string()).default([]),
  failed: z.array(z.object({ provider: z.string(), error: z.string() })).default([]),
})
export type LiveRefresh = z.infer<typeof liveRefreshSchema>
