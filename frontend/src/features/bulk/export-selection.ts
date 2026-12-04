import { z } from "zod"

/** What the export screen needs to show and size one chosen book. */
export const selectionItemSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  authors: z.array(z.string()).default([]),
  cover_image_id: z.string().nullable().default(null),
  has_file: z.boolean().default(false),
})
export type SelectionItem = z.infer<typeof selectionItemSchema>

/** `POST /export` rejects more ids than this. */
export const MAX_EXPORT_IDS = 10_000
export const EXPORT_HANDOFF_KEY = "codex.export.selection"

export function toSelectionItem(book: { id: string; title: string; authors: string[]; cover_image_id: string | null; has_file: boolean }): SelectionItem {
  return { id: book.id, title: book.title, authors: book.authors, cover_image_id: book.cover_image_id, has_file: book.has_file }
}

/** Existing order wins; incoming details replace stale ones; ids are unique; capped at the API limit. */
export function mergeSelection(existing: readonly SelectionItem[], incoming: readonly SelectionItem[]): SelectionItem[] {
  const byId = new Map(existing.map((item) => [item.id, item]))
  for (const item of incoming) byId.set(item.id, item)
  return [...byId.values()].slice(0, MAX_EXPORT_IDS)
}

/** `?ids=a,b,c` */
export function parseIdsParam(raw: string | null): string[] {
  if (!raw) return []
  return [...new Set(raw.split(",").map((id) => id.trim()).filter(Boolean))]
}

/**
 * The collection owns the multi-select store, which dies with the page. "Export selected" parks the chosen
 * books here (tab-scoped, one-shot) and navigates to /data, which picks them up.
 */
/** Leaves out what the schema defaults anyway: thousands of books must fit the tab's storage quota. */
function compactItem({ id, title, authors, cover_image_id, has_file }: SelectionItem): Partial<SelectionItem> {
  return { id, title, ...(authors.length ? { authors } : {}), ...(cover_image_id ? { cover_image_id } : {}), ...(has_file ? { has_file } : {}) }
}

export function stashHandoff(items: readonly SelectionItem[]): boolean {
  try {
    window.sessionStorage.setItem(EXPORT_HANDOFF_KEY, JSON.stringify(items.map(compactItem)))
    return true
  } catch {
    /* storage unavailable or full: the caller says so; the user can still pick books on the data page */
    return false
  }
}

/** Reads the parked selection without clearing it (safe for render-time initialisers under StrictMode). */
export function readHandoff(): SelectionItem[] {
  try {
    const raw = window.sessionStorage.getItem(EXPORT_HANDOFF_KEY)
    const list: unknown = raw ? JSON.parse(raw) : []
    if (!Array.isArray(list)) return []
    return list.flatMap((entry) => {
      const parsed = selectionItemSchema.safeParse(entry)
      return parsed.success ? [parsed.data] : []
    })
  } catch {
    return []
  }
}

export function clearHandoff(): void {
  try {
    window.sessionStorage.removeItem(EXPORT_HANDOFF_KEY)
  } catch {
    /* nothing to clear */
  }
}
