import { VIEWS, viewSchema, type ViewMode } from "@/lib/api/schemas/settings"

export const VIEW_PARAM = "view"
export const VIEW_STORAGE_KEY = "codex.view"
export const FALLBACK_VIEW: ViewMode = "library"

export const VIEW_LABELS: Record<ViewMode, string> = { list: "List", shelf: "Shelf", library: "Library" }

export function parseView(value: string | null | undefined): ViewMode | null {
  const parsed = viewSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

export function readStoredView(): ViewMode | null {
  try {
    return parseView(window.localStorage.getItem(VIEW_STORAGE_KEY))
  } catch {
    return null
  }
}

export function storeView(view: ViewMode): void {
  try {
    window.localStorage.setItem(VIEW_STORAGE_KEY, view)
  } catch {
    /* private mode: remembering the view is a nicety, not a requirement */
  }
}

/** URL param wins, then the remembered view, then the app default. */
export function resolveView(param: string | null | undefined, stored: ViewMode | null, fallback: ViewMode = FALLBACK_VIEW): ViewMode {
  return parseView(param) ?? stored ?? fallback
}

/** `?…` with `view` replaced and every other param (filters, book) kept. */
export function withView(current: URLSearchParams, view: ViewMode): URLSearchParams {
  const next = new URLSearchParams(current)
  next.set(VIEW_PARAM, view)
  return next
}

export { VIEWS }
export type { ViewMode }
