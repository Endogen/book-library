import { z } from "zod"

/** Rough averages for a library with typical covers (re-encoded <= 1600px) and EPUB/PDF copies. */
export const AVG_RECORD_BYTES = 2_500
export const AVG_COVER_BYTES = 120_000
export const AVG_FILE_BYTES = 2_000_000

export const LAST_EXPORT_KEY = "codex.export.last"

export const lastExportSchema = z.object({
  at: z.string(),
  bytes: z.number().nonnegative(),
  books: z.number().int().nonnegative(),
  includeFiles: z.boolean(),
  includeImages: z.boolean(),
  scope: z.enum(["all", "selection"]),
})
export type LastExport = z.infer<typeof lastExportSchema>

export interface EstimateInputs {
  books: number
  /** Books that have a digital copy. */
  withFile: number
  /** Books that have a cover; null when unknown (assume all). */
  withCover: number | null
  includeFiles: boolean
  includeImages: boolean
  reference?: LastExport | null
}

/** An archive is mostly covers and digital copies; the estimate is labelled "about" in the UI. */
export function estimateExportBytes(input: EstimateInputs): number {
  const { reference } = input
  if (reference && reference.books > 0 && reference.includeFiles === input.includeFiles && reference.includeImages === input.includeImages) {
    return Math.round((reference.bytes / reference.books) * input.books)
  }
  const covers = input.includeImages ? (input.withCover ?? input.books) * AVG_COVER_BYTES : 0
  const files = input.includeFiles ? input.withFile * AVG_FILE_BYTES : 0
  return input.books * AVG_RECORD_BYTES + covers + files
}

export const LAST_EXPORT_EVENT = "codex:last-export"

export function readLastExportRaw(): string | null {
  try {
    return window.localStorage.getItem(LAST_EXPORT_KEY)
  } catch {
    return null
  }
}

export function parseLastExport(raw: string | null): LastExport | null {
  if (!raw) return null
  try {
    const parsed = lastExportSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function readLastExport(): LastExport | null {
  return parseLastExport(readLastExportRaw())
}

export function recordLastExport(entry: LastExport): void {
  try {
    window.localStorage.setItem(LAST_EXPORT_KEY, JSON.stringify(entry))
  } catch {
    /* remembering is a convenience */
  }
  window.dispatchEvent(new Event(LAST_EXPORT_EVENT))
}
