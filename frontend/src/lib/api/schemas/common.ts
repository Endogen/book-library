import { z } from "zod"

/** Pydantic serialises Decimal as a string; accept number | numeric string. */
export const decimal = z
  .union([z.number(), z.string().trim().min(1).transform(Number)])
  .pipe(z.number().refine(Number.isFinite, "must be a finite number"))

export const nullableDecimal = decimal.nullable().default(null)
export const nullableString = z.string().nullable().default(null)
export const nullableInt = z.number().int().nullable().default(null)
export const stringList = z.array(z.string()).default([])

export const BINDINGS = ["hardcover", "paperback", "ebook", "audiobook", "other"] as const
export const RARITIES = ["common", "uncommon", "rare", "very_rare", "legendary"] as const
export const CONDITIONS = ["mint", "near_mint", "very_good", "good", "fair", "poor"] as const
export const READ_STATUSES = ["unread", "reading", "read", "abandoned"] as const
export const AVAILABILITIES = ["in_stock", "out_of_stock", "unknown", "preorder", "used_only"] as const
export const FILE_KINDS = ["epub", "pdf", "txt", "md", "html", "cbz", "other"] as const

export const bindingSchema = z.enum(BINDINGS)
export const raritySchema = z.enum(RARITIES)
export const conditionSchema = z.enum(CONDITIONS)
export const readStatusSchema = z.enum(READ_STATUSES)
export const availabilitySchema = z.enum(AVAILABILITIES)
export const fileKindSchema = z.enum(FILE_KINDS)

export type Binding = z.infer<typeof bindingSchema>
export type Rarity = z.infer<typeof raritySchema>
export type Condition = z.infer<typeof conditionSchema>
export type ReadStatus = z.infer<typeof readStatusSchema>
export type Availability = z.infer<typeof availabilitySchema>
export type FileKind = z.infer<typeof fileKindSchema>

/** `{ items, total, limit, offset }` list envelope. */
export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    total: z.number().int(),
    limit: z.number().int(),
    offset: z.number().int(),
  })
}
export type Page<T> = { items: T[]; total: number; limit: number; offset: number }

export const okSchema = z.object({ ok: z.boolean(), message: z.string().optional() })
