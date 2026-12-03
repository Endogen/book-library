import type { BookCandidate } from "@/lib/api/schemas/lookup"
import { EMPTY_VALUES, type BookFormValues } from "@/features/book-form/model"
import type { Book } from "@/lib/api/schemas/book"

/** The candidate fields the owner can compare and cherry-pick, in display order. */
export const COMPARE_FIELDS = [
  { key: "title", label: "Title" },
  { key: "subtitle", label: "Subtitle" },
  { key: "authors", label: "Authors" },
  { key: "publisher", label: "Publisher" },
  { key: "published_date", label: "Published" },
  { key: "page_count", label: "Pages" },
  { key: "language", label: "Language" },
  { key: "binding", label: "Binding" },
  { key: "dimensions", label: "Size" },
  { key: "edition", label: "Edition" },
  { key: "series_name", label: "Series" },
  { key: "series_index", label: "Volume" },
  { key: "categories", label: "Categories" },
  { key: "summary", label: "Summary" },
  { key: "cover_url", label: "Cover" },
] as const

export type CompareField = (typeof COMPARE_FIELDS)[number]["key"]

export interface ProviderCandidate {
  provider: string
  candidate: BookCandidate
}

/** provider key chosen for each field. */
export type Choice = Partial<Record<CompareField, string>>

type Dimensions = NonNullable<Book["dimensions"]>
/** A compared value: text, a number, a list, or (for `dimensions`) the three measurements in millimetres. */
export type FieldValue = string | number | string[] | Dimensions

export interface FieldOption {
  /** The raw value as the providers returned it (first of the group). */
  value: FieldValue
  /** Providers that agree on this value. */
  providers: string[]
}

const SIZE_KEYS = ["height_mm", "width_mm", "thickness_mm"] as const
const isDimensions = (v: unknown): v is Dimensions => typeof v === "object" && v !== null && !Array.isArray(v)

function rawValue(candidate: BookCandidate, field: CompareField): FieldValue | null {
  const value = candidate[field] as FieldValue | null | undefined
  if (value === null || value === undefined) return null
  if (isDimensions(value)) return SIZE_KEYS.some((k) => value[k] !== null) ? value : null
  if (typeof value === "string") return value.trim() === "" ? null : value.trim()
  if (Array.isArray(value)) return value.length === 0 ? null : value
  return value
}

/** "Clarke, Susanna" and "Susanna Clarke" are the same person for comparison purposes. */
function personKey(name: string): string {
  const parts = name.split(",").map((p) => p.trim())
  return (parts.length === 2 ? `${parts[1]} ${parts[0]}` : name).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim()
}

/** Normalised string used to decide whether two providers disagree. */
export function comparisonKey(field: CompareField, value: FieldValue): string {
  if (isDimensions(value)) return SIZE_KEYS.map((k) => value[k] ?? "").join("|")
  if (field === "authors" && Array.isArray(value)) return value.map(personKey).sort().join("|")
  if (Array.isArray(value)) return value.map((v) => v.toLowerCase().trim()).sort().join("|")
  if (field === "cover_url") return String(value)
  return String(value).toLowerCase().replace(/\s+/g, " ").trim()
}

export function valueOf(entry: ProviderCandidate, field: CompareField) {
  return rawValue(entry.candidate, field)
}

/** Distinct values of one field across providers, each with the providers that returned it. */
export function fieldOptions(field: CompareField, entries: ProviderCandidate[]): FieldOption[] {
  const groups = new Map<string, FieldOption>()
  for (const entry of entries) {
    const value = rawValue(entry.candidate, field)
    if (value === null) continue
    const key = comparisonKey(field, value)
    const group = groups.get(key)
    if (group) group.providers.push(entry.provider)
    else groups.set(key, { value, providers: [entry.provider] })
  }
  return [...groups.values()]
}

/** Fields where at least two providers disagree (the ones to highlight). */
export function differingFields(entries: ProviderCandidate[]): CompareField[] {
  return COMPARE_FIELDS.filter((f) => fieldOptions(f.key, entries).length > 1).map((f) => f.key)
}

/** Fields at least one provider has a value for. */
export function availableFields(entries: ProviderCandidate[]): CompareField[] {
  return COMPARE_FIELDS.filter((f) => fieldOptions(f.key, entries).length > 0).map((f) => f.key)
}

const hasValue = (entries: ProviderCandidate[], provider: string, field: CompareField) =>
  entries.some((e) => e.provider === provider && rawValue(e.candidate, field) !== null)

/**
 * Starting selection: the backend's merged candidate decides (`field_sources`), the default provider
 * fills what it does not name, and any other provider with a value fills the rest.
 */
export function initialChoice(entries: ProviderCandidate[], defaultProvider: string | null, merged?: BookCandidate | null): Choice {
  const order = [...entries.map((e) => e.provider)].sort((a, b) => Number(b === defaultProvider) - Number(a === defaultProvider))
  const choice: Choice = {}
  for (const { key } of COMPARE_FIELDS) {
    const named = merged?.field_sources[key]
    const pick = named && hasValue(entries, named, key) ? named : order.find((p) => hasValue(entries, p, key))
    if (pick) choice[key] = pick
  }
  return choice
}

export type ChoiceAction =
  | { type: "pick"; field: CompareField; provider: string }
  | { type: "all"; provider: string; entries: ProviderCandidate[] }
  | { type: "reset"; choice: Choice }

export function choiceReducer(state: Choice, action: ChoiceAction): Choice {
  switch (action.type) {
    case "pick":
      return { ...state, [action.field]: action.provider }
    case "all": {
      const next = { ...state }
      for (const { key } of COMPARE_FIELDS) if (hasValue(action.entries, action.provider, key)) next[key] = action.provider
      return next
    }
    case "reset":
      return action.choice
  }
}

/** The provider each field currently comes from is "wholesale" when one provider supplies every field it has. */
export function wholesaleProvider(entries: ProviderCandidate[], choice: Choice): string | null {
  for (const e of entries) {
    const mine = COMPARE_FIELDS.filter((f) => rawValue(e.candidate, f.key) !== null)
    if (mine.length > 0 && mine.every((f) => choice[f.key] === e.provider)) return e.provider
  }
  return null
}

export type Resolved = Partial<Record<CompareField, FieldValue>>

export function resolveChoice(entries: ProviderCandidate[], choice: Choice): Resolved {
  const out: Resolved = {}
  for (const { key } of COMPARE_FIELDS) {
    const entry = entries.find((e) => e.provider === choice[key])
    const value = entry ? rawValue(entry.candidate, key) : null
    if (value !== null) out[key] = value
  }
  return out
}

/** A compared value as plain text ("" for a missing one or the size, which has its own display). */
export const displayText = (v: FieldValue | undefined): string => (v === undefined || isDimensions(v) ? "" : Array.isArray(v) ? v.join(", ") : String(v))
const mm = (v: FieldValue | undefined, key: (typeof SIZE_KEYS)[number]): string => (isDimensions(v) && v[key] !== null ? String(v[key]) : "")

/** Resolved candidate fields as form values (cover is handled separately by the review step). */
export function toFormValues(resolved: Resolved, barcode: string | null): Partial<BookFormValues> {
  const values: Partial<BookFormValues> = {
    title: displayText(resolved.title),
    subtitle: displayText(resolved.subtitle),
    authors: Array.isArray(resolved.authors) ? resolved.authors : [],
    barcode: barcode ?? "",
    publisher: displayText(resolved.publisher),
    published_date: displayText(resolved.published_date),
    page_count: displayText(resolved.page_count),
    language: displayText(resolved.language).toLowerCase().slice(0, 2),
    edition: displayText(resolved.edition),
    series_name: displayText(resolved.series_name),
    series_index: displayText(resolved.series_index),
    summary: displayText(resolved.summary),
    categories: Array.isArray(resolved.categories) ? resolved.categories : [],
    height_mm: mm(resolved.dimensions, "height_mm"),
    width_mm: mm(resolved.dimensions, "width_mm"),
    thickness_mm: mm(resolved.dimensions, "thickness_mm"),
  }
  const binding = displayText(resolved.binding)
  if (binding) values.binding = binding as BookFormValues["binding"]
  return { ...EMPTY_VALUES, ...values }
}

export function coverUrlOf(resolved: Resolved): string | null {
  return typeof resolved.cover_url === "string" ? resolved.cover_url : null
}

/** Display name for a provider key until `GET /providers` has loaded. */
export function providerLabel(key: string, names: Record<string, string> = {}): string {
  return names[key] ?? key.replace(/(^|[-_])(\w)/g, (_, sep: string, c: string) => (sep ? " " : "") + c.toUpperCase())
}
