import { z } from "zod"
import { availabilitySchema, bindingSchema, nullableDecimal, nullableInt, nullableString, pageSchema, stringList } from "./common"
import { liveRefreshSchema } from "./book"

/** Most wanted first: the order the backend sorts by. */
export const WISH_PRIORITIES = ["high", "medium", "low"] as const
export const wishPrioritySchema = z.enum(WISH_PRIORITIES)
export type WishPriority = z.infer<typeof wishPrioritySchema>

/** A book the owner wants but does not own yet (`GET /wishlist`, owner only). */
export const wishItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: nullableString,
  authors: stringList,
  barcode: nullableString,
  isbn10: nullableString,
  publisher: nullableString,
  published_date: nullableString,
  language: nullableString,
  page_count: nullableInt,
  summary: nullableString,
  series_name: nullableString,
  series_index: nullableDecimal,
  categories: stringList,
  binding: bindingSchema.nullable().default(null),
  cover_image_id: nullableString,
  metadata_source: nullableString,
  priority: wishPrioritySchema.default("medium"),
  notes: nullableString,
  /** The most the owner would pay. */
  target_price: nullableDecimal,
  target_currency: nullableString,
  /** Publisher / provider list price, remembered from the lookup. */
  list_price: nullableDecimal,
  list_currency: nullableString,
  live_price: nullableDecimal,
  live_currency: nullableString,
  live_availability: availabilitySchema.nullable().default(null),
  live_source: nullableString,
  live_url: nullableString,
  live_checked_at: nullableString,
  created_at: nullableString,
  updated_at: nullableString,
  /** A book of the collection that is this one (bought or added meanwhile). */
  owned_book_id: nullableString,
})
export type WishItem = z.infer<typeof wishItemSchema>

export const wishPageSchema = pageSchema(wishItemSchema)
export type WishPage = z.infer<typeof wishPageSchema>

/** Writable fields of `POST /wishlist` and `PATCH /wishlist/{id}` (the backend rejects any other). */
export const wishInputSchema = wishItemSchema
  .omit({
    id: true,
    created_at: true,
    updated_at: true,
    owned_book_id: true,
    live_price: true,
    live_currency: true,
    live_availability: true,
    live_source: true,
    live_url: true,
    live_checked_at: true,
  })
  .partial()
  .extend({
    title: z.string().min(1, "Title is required"),
    /** Create only: a cover the server downloads (a lookup candidate's `cover_url`). */
    cover_url: z.string().nullable().optional(),
  })
export type WishInput = z.input<typeof wishInputSchema>
export type WishPatch = Partial<Omit<WishInput, "cover_url">>

/** `POST /wishlist/{id}/acquire`: the purchase; every book field comes from the wished item. */
export interface WishPurchase {
  buy_price?: number | null
  buy_currency?: string | null
  buy_date?: string | null
  bought_at?: string | null
}

export const wishMatchSchema = z.object({
  id: z.string(),
  title: z.string(),
  authors: stringList,
  barcode: nullableString,
  match: z.enum(["barcode", "title"]),
})
export type WishMatch = z.infer<typeof wishMatchSchema>

/** `GET /wishlist/matches`: owned and wished books that are this one. */
export const wishMatchesSchema = z.object({ owned: z.array(wishMatchSchema).default([]), wished: z.array(wishMatchSchema).default([]) })
export type WishMatches = z.infer<typeof wishMatchesSchema>

/** `POST /wishlist/{id}/live/refresh`: the updated item plus who answered, like the book's refresh. */
export const wishLiveRefreshSchema = liveRefreshSchema.omit({ live: true }).extend({ item: wishItemSchema })
export type WishLiveRefresh = z.infer<typeof wishLiveRefreshSchema>
