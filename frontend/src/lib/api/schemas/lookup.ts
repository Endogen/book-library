import { z } from "zod"
import { bookSchema } from "./book"
import { availabilitySchema, decimal, nullableDecimal, nullableInt, nullableString } from "./common"

export const capabilitySchema = z.enum(["metadata", "cover", "price", "search_by_text"])

export const providerSchema = z.object({
  key: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  is_default: z.boolean(),
  priority: z.number().int(),
  configured: z.boolean().default(true),
  capabilities: z.array(capabilitySchema).default([]),
  config_schema: z
    .array(
      z.object({
        field: z.string(),
        label: z.string(),
        secret: z.boolean().default(false),
        required: z.boolean().default(false),
      }),
    )
    .default([]),
  has_secrets: z.record(z.string(), z.boolean()).default({}),
  /** Stored values of NON-secret config fields only (secrets never leave the server). */
  config: z.record(z.string(), z.string()).default({}),
})
export type Provider = z.infer<typeof providerSchema>
export const providersSchema = z.array(providerSchema)

export const providerUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  is_default: z.boolean().optional(),
  priority: z.number().int().optional(),
  /** A string sets a field, null/blank clears it, omitted keeps it. */
  config: z.record(z.string(), z.string().nullable()).optional(),
})
export type ProviderUpdate = z.infer<typeof providerUpdateSchema>

/** What `booklib.providers.base.BookCandidate` carries: the book fields a provider can fill in, plus provenance. */
export const bookCandidateSchema = bookSchema
  .pick({
    title: true,
    subtitle: true,
    authors: true,
    barcode: true,
    isbn10: true,
    publisher: true,
    published_date: true,
    language: true,
    page_count: true,
    summary: true,
    binding: true,
    categories: true,
    dimensions: true,
  })
  .extend({
    cover_url: nullableString,
    provider: z.string(),
    provider_url: nullableString,
    confidence: decimal.default(0),
    /** Backend extras: list price, availability, community rating (and its count) and (merged candidate only) which provider each field came from. */
    list_price: nullableDecimal,
    currency: nullableString,
    community_rating: nullableDecimal,
    community_ratings_count: nullableInt,
    availability: availabilitySchema.nullable().default(null),
    field_sources: z.record(z.string(), z.string()).default({}),
  })
export type BookCandidate = z.infer<typeof bookCandidateSchema>
/** What the import route needs of a candidate: the backend requires a title and a provider and defaults the rest. A parsed `BookCandidate` is one. */
export type CandidateToImport = Pick<BookCandidate, "title" | "provider"> & Partial<BookCandidate>

export const barcodeLookupSchema = z.object({
  code: z.string(),
  normalised_code: z.string().nullable().default(null),
  results: z.array(
    z.object({
      provider: z.string(),
      ok: z.boolean(),
      error: z.string().nullable().optional(),
      candidate: bookCandidateSchema.nullable().default(null),
    }),
  ),
  default_provider: z.string().nullable().default(null),
  duplicate_book_id: z.string().nullable().default(null),
  /** Best-of-all candidate (default provider preferred) with `field_sources`; absent on older backends. */
  merged: bookCandidateSchema.nullable().default(null),
})
export type BarcodeLookup = z.infer<typeof barcodeLookupSchema>

export const textLookupSchema = z.object({
  results: z.array(z.object({ provider: z.string(), ok: z.boolean().default(true), error: z.string().nullable().default(null), candidates: z.array(bookCandidateSchema).default([]) })),
})
export type TextLookup = z.infer<typeof textLookupSchema>
