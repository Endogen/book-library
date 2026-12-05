import type { SelectOption } from "@/components/ui/select"
import type { AppSettings, AppSettingsUpdate } from "@/lib/api/schemas"
import { normaliseColumns } from "@/lib/book-columns"
import { currencyOptions, withCurrent } from "@/lib/currencies"
import { moveItem } from "../providers/provider-rules"

export { currencyOptions }

/** The default view is not part of this draft: its cards save on click (see `default-view.tsx`). */
export interface LibraryDraft {
  columns: string[]
  currency: string
  locale: string
}

export function draftFromSettings(s: AppSettings): LibraryDraft {
  return { columns: normaliseColumns(s.ui.columns), currency: s.currency, locale: s.locale }
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i])

/** `PUT /settings` is a partial merge: send only what differs from what is saved. */
export function settingsPatch(draft: LibraryDraft, saved: AppSettings): AppSettingsUpdate | null {
  const ui: NonNullable<AppSettingsUpdate["ui"]> = {}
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

export const LOCALES = [
  { value: "en", label: "English" },
  { value: "de", label: "Deutsch" },
  { value: "fr", label: "Français" },
  { value: "es", label: "Español" },
  { value: "it", label: "Italiano" },
  { value: "nl", label: "Nederlands" },
  { value: "pt", label: "Português" },
] as const


export const localeOptions = (current: string): SelectOption[] =>
  withCurrent(
    LOCALES.map((l) => l.value),
    current,
  ).map((value) => ({ value, label: LOCALES.find((l) => l.value === value)?.label ?? value }))
