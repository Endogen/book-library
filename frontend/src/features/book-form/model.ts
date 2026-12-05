import { z } from "zod"
import { ApiError } from "@/lib/api/errors"
import { BINDINGS, CONDITIONS, RARITIES, READ_STATUSES, type Binding, type Condition, type Rarity, type ReadStatus } from "@/lib/api/schemas/common"
import type { Book, BookInput, BookPatch } from "@/lib/api/schemas/book"
import { MAX_MM, MIN_MM } from "@/lib/dimensions"
import { checkBarcode } from "@/lib/isbn"

/** What the form edits. Text inputs hold strings; the payload helpers turn them into API values. */
export interface BookFormValues {
  title: string
  subtitle: string
  authors: string[]
  barcode: string
  page_count: string
  summary: string
  language: string
  publisher: string
  published_date: string
  series_name: string
  series_index: string
  edition: string
  binding: Binding | ""
  rarity: Rarity | ""
  rating: number | null
  review: string
  tags: string[]
  categories: string[]
  condition: Condition | ""
  buy_price: string
  buy_currency: string
  buy_date: string
  bought_at: string
  is_signed: boolean
  is_first_edition: boolean
  read_status: ReadStatus
  started_date: string
  read_date: string
  /** The page of the open read; only sent while the status is `reading`. */
  current_page: string
  location: string
  lent_to: string
  notes: string
  height_mm: string
  width_mm: string
  thickness_mm: string
}

export const EMPTY_VALUES: BookFormValues = {
  title: "",
  subtitle: "",
  authors: [],
  barcode: "",
  page_count: "",
  summary: "",
  language: "",
  publisher: "",
  published_date: "",
  series_name: "",
  series_index: "",
  edition: "",
  binding: "",
  rarity: "",
  rating: null,
  review: "",
  tags: [],
  categories: [],
  condition: "",
  buy_price: "",
  buy_currency: "",
  buy_date: "",
  bought_at: "",
  is_signed: false,
  is_first_edition: false,
  read_status: "unread",
  started_date: "",
  read_date: "",
  current_page: "",
  location: "",
  lent_to: "",
  notes: "",
  height_mm: "",
  width_mm: "",
  thickness_mm: "",
}

/** Where a field lives on the form, so errors can open the right accordion section. */
export const SECTION_OF: Record<keyof BookFormValues, "general" | "collector" | "dimensions"> = {
  title: "general", subtitle: "general", authors: "general", barcode: "general", page_count: "general", summary: "general",
  language: "general", publisher: "general", published_date: "general", series_name: "general", series_index: "general",
  edition: "general", binding: "general", rarity: "general", rating: "general", review: "general",
  tags: "collector", categories: "collector", condition: "collector", buy_price: "collector", buy_currency: "collector",
  buy_date: "collector", bought_at: "collector", is_signed: "collector", is_first_edition: "collector", read_status: "collector",
  started_date: "collector", read_date: "collector", current_page: "collector", location: "collector", lent_to: "collector", notes: "collector",
  height_mm: "dimensions", width_mm: "dimensions", thickness_mm: "dimensions",
}

/* ------------------------------------------------------------------ schema */

const optional = <T extends z.ZodType>(schema: T) => z.union([z.literal(""), schema])

/** A real calendar day: Date.parse rolls 2024-02-30 over to March 1st, so the parsed day must print back the same. */
export function isCalendarDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const time = Date.parse(`${v}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === v
}

const isoDate = z.string().refine(isCalendarDate, "Use a real date, like 2024-03-18")
const numberText = (min: number, max: number, label: string, integer = false) =>
  z.string().refine((v) => {
    const n = Number(v.replace(",", "."))
    return Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n))
  }, `${label} must be ${integer ? "a whole number" : "a number"} between ${min} and ${max}`)

const millimetres = optional(numberText(MIN_MM, MAX_MM, "Size"))

export const bookFormSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(500, "Keep the title under 500 characters"),
  subtitle: z.string().max(500),
  authors: z.array(z.string()),
  barcode: z.string().refine((v) => v.trim() === "" || checkBarcode(v).valid, "That is not a valid ISBN or barcode (check the digits)"),
  page_count: optional(numberText(0, 100000, "Pages", true)),
  summary: z.string().max(20000),
  language: optional(z.string().regex(/^[A-Za-z]{2}$/, "Two letters, like en or de")),
  publisher: z.string().max(500),
  published_date: optional(z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, "Use YYYY, YYYY-MM or YYYY-MM-DD")),
  series_name: z.string().max(500),
  series_index: optional(numberText(0, 999999, "Volume")),
  edition: z.string().max(500),
  binding: z.union([z.literal(""), z.enum(BINDINGS)]),
  rarity: z.union([z.literal(""), z.enum(RARITIES)]),
  rating: z.number().min(0, "Rating is 0 to 5").max(5, "Rating is 0 to 5").nullable(),
  review: z.string().max(20000, "Keep the review under 20,000 characters"),
  tags: z.array(z.string()),
  categories: z.array(z.string()),
  condition: z.union([z.literal(""), z.enum(CONDITIONS)]),
  buy_price: optional(numberText(0, 9_999_999_999, "Price")),
  buy_currency: optional(z.string().regex(/^[A-Za-z]{3}$/, "Three letters, like EUR")),
  buy_date: optional(isoDate),
  bought_at: z.string().max(500),
  is_signed: z.boolean(),
  is_first_edition: z.boolean(),
  read_status: z.enum(READ_STATUSES),
  started_date: optional(isoDate),
  read_date: optional(isoDate),
  current_page: optional(numberText(0, 100000, "Page", true)),
  location: z.string().max(500),
  lent_to: z.string().max(500),
  notes: z.string().max(20000),
  height_mm: millimetres,
  width_mm: millimetres,
  thickness_mm: millimetres,
})

/* ----------------------------------------------------------------- payload */

const text = (v: string): string | null => v.trim() || null
const num = (v: string): number | null => (v.trim() === "" ? null : Number(v.replace(",", ".")))
const list = (v: string[]): string[] => [...new Set(v.map((s) => s.trim()).filter(Boolean))]

function dimensionsOf(v: BookFormValues): { height_mm: number | null; width_mm: number | null; thickness_mm: number | null } | null {
  const dims = { height_mm: num(v.height_mm), width_mm: num(v.width_mm), thickness_mm: num(v.thickness_mm) }
  return Object.values(dims).every((d) => d === null) ? null : dims
}

/** Turns form values into the API body: trimmed text, null for blanks, numbers for numerals, ISBN normalised. */
export function toPayload(v: BookFormValues): BookInput {
  const barcode = v.barcode.trim() ? checkBarcode(v.barcode).code : null
  return {
    title: v.title.trim(),
    subtitle: text(v.subtitle),
    authors: list(v.authors),
    barcode,
    publisher: text(v.publisher),
    published_date: text(v.published_date),
    language: text(v.language)?.toLowerCase() ?? null,
    page_count: num(v.page_count),
    summary: text(v.summary),
    series_name: text(v.series_name),
    series_index: num(v.series_index),
    edition: text(v.edition),
    binding: v.binding || null,
    rarity: v.rarity || null,
    rating: v.rating,
    review: text(v.review),
    dimensions: dimensionsOf(v),
    tags: list(v.tags),
    categories: list(v.categories),
    condition: v.condition || null,
    buy_price: num(v.buy_price),
    buy_currency: text(v.buy_currency)?.toUpperCase() ?? null,
    buy_date: text(v.buy_date),
    bought_at: text(v.bought_at),
    is_signed: v.is_signed,
    is_first_edition: v.is_first_edition,
    read_status: v.read_status,
    started_date: text(v.started_date),
    read_date: text(v.read_date),
    current_page: v.read_status === "reading" ? num(v.current_page) : null,
    location: text(v.location),
    lent_to: text(v.lent_to),
    notes: text(v.notes),
  }
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/**
 * The PATCH body: only fields whose payload value differs from the one the form started with.
 * `title` is never sent as null.
 */
export function diffPayload(before: BookFormValues, after: BookFormValues): BookPatch {
  const a = toPayload(before) as Record<string, unknown>
  const b = toPayload(after) as Record<string, unknown>
  const patch: Record<string, unknown> = {}
  for (const key of Object.keys(b)) if (!same(a[key], b[key])) patch[key] = b[key]
  return patch as BookPatch
}

/* ---------------------------------------------------------------- from API */

const s = (v: string | null | undefined): string => v ?? ""
const n = (v: number | null | undefined): string => (v === null || v === undefined ? "" : String(v))

/** Form values for an existing book (edit page). */
export function valuesFromBook(book: Book): BookFormValues {
  return {
    title: book.title,
    subtitle: s(book.subtitle),
    authors: book.authors,
    barcode: s(book.barcode),
    page_count: n(book.page_count),
    summary: s(book.summary),
    language: s(book.language),
    publisher: s(book.publisher),
    published_date: s(book.published_date),
    series_name: s(book.series_name),
    series_index: n(book.series_index),
    edition: s(book.edition),
    binding: book.binding ?? "",
    rarity: book.rarity ?? "",
    rating: book.rating,
    review: s(book.review),
    tags: book.tags,
    categories: book.categories,
    condition: book.condition ?? "",
    buy_price: n(book.buy_price),
    buy_currency: s(book.buy_currency),
    buy_date: s(book.buy_date),
    bought_at: s(book.bought_at),
    is_signed: book.is_signed,
    is_first_edition: book.is_first_edition,
    read_status: book.read_status ?? "unread",
    started_date: s(book.started_date),
    read_date: s(book.read_date),
    current_page: n(book.current_page),
    location: s(book.location),
    lent_to: s(book.lent_to),
    notes: s(book.notes),
    height_mm: n(book.dimensions?.height_mm),
    width_mm: n(book.dimensions?.width_mm),
    thickness_mm: n(book.dimensions?.thickness_mm),
  }
}

/* -------------------------------------------------------------- API errors */

/** `loc` like ["body","dimensions","height_mm"] -> "height_mm"; keeps only fields the form knows. */
export function fieldErrorsFromApi(error: unknown): Partial<Record<keyof BookFormValues, string>> {
  if (!(error instanceof ApiError) || error.status !== 422) return {}
  const entries = (error.details as { errors?: { loc?: unknown[]; message?: string }[] } | undefined)?.errors ?? []
  const out: Partial<Record<keyof BookFormValues, string>> = {}
  for (const entry of entries) {
    const key = [...(entry.loc ?? [])].reverse().find((part) => typeof part === "string" && part in EMPTY_VALUES) as keyof BookFormValues | undefined
    if (key && entry.message && !out[key]) out[key] = entry.message.replace(/^Value error, /, "")
  }
  return out
}
