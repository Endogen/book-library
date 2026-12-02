import { EMPTY_VALUES, type BookFormValues } from "./model"

const PREFIX = "codex.draft."
const MAX_AGE_MS = 14 * 24 * 3600 * 1000

export interface Draft {
  values: BookFormValues
  savedAt: number
}

/** True when the values differ from a blank form (an empty draft is not worth keeping). */
export function hasContent(values: BookFormValues): boolean {
  return (Object.keys(EMPTY_VALUES) as (keyof BookFormValues)[]).some((k) => JSON.stringify(values[k]) !== JSON.stringify(EMPTY_VALUES[k]))
}

export function saveDraft(key: string, values: BookFormValues, now = Date.now()): void {
  try {
    if (hasContent(values)) window.localStorage.setItem(PREFIX + key, JSON.stringify({ values, savedAt: now } satisfies Draft))
    else window.localStorage.removeItem(PREFIX + key)
  } catch {
    // Storage full or blocked: drafts are best effort.
  }
}

export function loadDraft(key: string, now = Date.now()): Draft | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Draft>
    if (!parsed.values || typeof parsed.savedAt !== "number" || now - parsed.savedAt > MAX_AGE_MS) return null
    return { values: { ...EMPTY_VALUES, ...parsed.values }, savedAt: parsed.savedAt }
  } catch {
    return null
  }
}

export function clearDraft(key: string): void {
  try {
    window.localStorage.removeItem(PREFIX + key)
  } catch {
    // ignore
  }
}
