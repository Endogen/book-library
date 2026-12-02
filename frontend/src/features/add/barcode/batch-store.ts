import type { BookCandidate } from "@/lib/api/schemas/lookup"

export type BatchStatus = "looking" | "found" | "missing" | "duplicate" | "failed" | "saving" | "saved" | "error"

export interface BatchItem {
  code: string
  status: BatchStatus
  /** Best candidate (default provider with fallback) once known. */
  candidate: BookCandidate | null
  /** Existing book when the code is already owned. */
  duplicateId: string | null
  /** Saved book id. */
  bookId: string | null
  message: string | null
}

export type BatchAction =
  | { type: "add"; code: string }
  | { type: "found"; code: string; candidate: BookCandidate; duplicateId: string | null }
  | { type: "missing"; code: string; duplicateId: string | null; message?: string }
  | { type: "failed"; code: string; message: string }
  | { type: "retry"; code: string }
  | { type: "saving"; code: string }
  | { type: "saved"; code: string; bookId: string }
  | { type: "error"; code: string; message: string }
  | { type: "remove"; code: string }
  | { type: "clear-saved" }
  | { type: "restore"; items: BatchItem[] }

const blank = (code: string): BatchItem => ({ code, status: "looking", candidate: null, duplicateId: null, bookId: null, message: null })

const patch = (items: BatchItem[], code: string, change: Partial<BatchItem>) => items.map((i) => (i.code === code ? { ...i, ...change } : i))

type Handlers = { [K in BatchAction["type"]]: (items: BatchItem[], action: Extract<BatchAction, { type: K }>) => BatchItem[] }

const HANDLERS: Handlers = {
  add: (items, a) => (items.some((i) => i.code === a.code) ? items : [blank(a.code), ...items]),
  found: (items, a) => patch(items, a.code, { status: a.duplicateId ? "duplicate" : "found", candidate: a.candidate, duplicateId: a.duplicateId, message: null }),
  missing: (items, a) => patch(items, a.code, { status: a.duplicateId ? "duplicate" : "missing", duplicateId: a.duplicateId, message: a.message ?? null }),
  failed: (items, a) => patch(items, a.code, { status: "failed", message: a.message }),
  retry: (items, a) => patch(items, a.code, { status: "looking", message: null }),
  saving: (items, a) => patch(items, a.code, { status: "saving", message: null }),
  saved: (items, a) => patch(items, a.code, { status: "saved", bookId: a.bookId }),
  error: (items, a) => patch(items, a.code, { status: "error", message: a.message }),
  remove: (items, a) => items.filter((i) => i.code !== a.code),
  "clear-saved": (items) => items.filter((i) => i.status !== "saved"),
  restore: (_items, a) => a.items,
}

export function batchReducer(items: BatchItem[], action: BatchAction): BatchItem[] {
  return (HANDLERS[action.type] as (items: BatchItem[], action: BatchAction) => BatchItem[])(items, action)
}

/** Items the "save all" button will create: found with a candidate, or ones that failed to save before. */
export const savable = (items: BatchItem[]): BatchItem[] => items.filter((i) => (i.status === "found" || i.status === "error") && i.candidate)

export function summarize(items: BatchItem[]): Record<BatchStatus, number> {
  const counts: Record<BatchStatus, number> = { looking: 0, found: 0, missing: 0, duplicate: 0, failed: 0, saving: 0, saved: 0, error: 0 }
  for (const i of items) counts[i.status]++
  return counts
}

const KEY = "codex.batch.tray"

export function loadTray(): BatchItem[] {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(KEY) ?? "[]") as BatchItem[]
    // A reload interrupts lookups and saves: restart them.
    return parsed.map((i) => (i.status === "saving" ? { ...i, status: "found" as const } : i))
  } catch {
    return []
  }
}

export function saveTray(items: BatchItem[]): void {
  try {
    if (items.length === 0) window.sessionStorage.removeItem(KEY)
    else window.sessionStorage.setItem(KEY, JSON.stringify(items))
  } catch {
    // The tray is a convenience across reloads, not a source of truth.
  }
}
