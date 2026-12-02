import type { AppSettings, AppSettingsUpdate, ViewMode } from "@/lib/api/schemas"
import { normaliseColumns } from "@/lib/book-columns"
import { moveItem } from "../providers/provider-rules"

export interface LibraryDraft {
  default_view: ViewMode
  columns: string[]
  currency: string
  locale: string
}

export function draftFromSettings(s: AppSettings): LibraryDraft {
  return { default_view: s.ui.default_view, columns: normaliseColumns(s.ui.columns), currency: s.currency, locale: s.locale }
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i])

/** `PUT /settings` is a partial merge: send only what differs from what is saved. */
export function settingsPatch(draft: LibraryDraft, saved: AppSettings): AppSettingsUpdate | null {
  const ui: NonNullable<AppSettingsUpdate["ui"]> = {}
  if (draft.default_view !== saved.ui.default_view) ui.default_view = draft.default_view
  if (!sameList(draft.columns, normaliseColumns(saved.ui.columns))) ui.columns = draft.columns
  const patch: AppSettingsUpdate = {}
  if (Object.keys(ui).length > 0) patch.ui = ui
  if (draft.currency !== saved.currency) patch.currency = draft.currency
  if (draft.locale !== saved.locale) patch.locale = draft.locale
  return Object.keys(patch).length > 0 ? patch : null
}

export function toggleColumn(columns: readonly string[], key: string, on: boolean): string[] {
  if (on) return columns.includes(key) ? [...columns] : [...columns, key]
  return key === "title" ? [...columns] : columns.filter((c) => c !== key)
}

export function moveColumn(columns: readonly string[], key: string, delta: -1 | 1): string[] {
  const from = columns.indexOf(key)
  const to = from + delta
  if (from < 0 || to < 0 || to >= columns.length) return [...columns]
  return moveItem(columns, from, to)
}

export const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "JPY", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN", "CZK"] as const
export const LOCALES = [
  { value: "en", label: "English" },
  { value: "de", label: "Deutsch" },
  { value: "fr", label: "Français" },
  { value: "es", label: "Español" },
  { value: "it", label: "Italiano" },
  { value: "nl", label: "Nederlands" },
  { value: "pt", label: "Português" },
] as const

/** Keeps a saved value selectable even when it is not in the short list. */
export function withCurrent<T extends string>(options: readonly T[], current: string): string[] {
  return options.includes(current as T) ? [...options] : [current, ...options]
}
