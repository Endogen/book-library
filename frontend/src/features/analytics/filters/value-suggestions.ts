"use client"

import { useAnalyticsQuery } from "@/lib/api/analytics"
import type { FieldMeta } from "../model/filter-model"

const NONE = { measures: [], dimensions: [] }

/** Groupable text-like fields without a fixed vocabulary are worth asking the engine for. */
const wantsLookup = (field: FieldMeta | undefined): field is FieldMeta => !!field && !field.values && field.groupable && (field.kind === "text" || field.kind === "array")

/**
 * Autocomplete values for a rule: the fixed vocabulary of an enum, otherwise the most common values of that
 * dimension in the library (one cheap grouped query, cached). Filter-only fields and numbers get none.
 */
export function useValueSuggestions(field: FieldMeta | undefined): string[] {
  const key = wantsLookup(field) ? field.key : null
  const query = useAnalyticsQuery(key ? { measures: ["books"], dimensions: [key], sort: [{ by: "books", dir: "desc" }], limit: 100 } : NONE, { enabled: key !== null })
  if (field?.values) return field.values
  const rows = key ? (query.data?.rows ?? []) : []
  return rows.map((r) => r[key ?? ""]).filter((v): v is string => typeof v === "string" && v !== "")
}
