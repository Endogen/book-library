import type { ImportAction, ImportResult } from "@/lib/api/schemas"
import { pluralize } from "@/lib/format"

export type Tone = "success" | "warning" | "danger" | "neutral"
export type TileKey = "imported" | "updated" | "skipped" | "conflicts" | "errors" | "warnings"

export interface Tile {
  key: TileKey
  label: string
  value: number
  tone: Tone
}

export interface ImportSummary {
  headline: string
  tone: Tone
  tiles: Tile[]
  /** Importing would change nothing. */
  nothingToDo: boolean
  settingsNote: string | null
  /** What happened to the wishlist a whole-library archive carried. */
  wishlistNote: string | null
}

function conditionalHeadline(r: ImportResult): string {
  const parts = [`add ${pluralize(r.imported, "book")}`]
  if (r.updated) parts.push(`update ${r.updated}`)
  if (r.skipped) parts.push(`skip ${r.skipped}`)
  return `This would ${join(parts)}.`
}

function pastHeadline(r: ImportResult): string {
  const done = [`Imported ${pluralize(r.imported, "book")}`]
  if (r.updated) done.push(`updated ${r.updated}`)
  if (r.skipped) done.push(`skipped ${r.skipped}`)
  return `${join(done)}.`
}

function nothingChangedHeadline(r: ImportResult): string {
  const rejected = r.errors.length
  if (rejected > 0) return `Nothing could be imported: ${pluralize(rejected, "record")} ${rejected === 1 ? "was" : "were"} rejected.`
  return `Nothing new: ${r.skipped === 1 ? "the book is" : `all ${pluralize(r.skipped, "book")} are`} already in the library.`
}

function headlineFor(r: ImportResult): string {
  // Only wishes change: the wishlist note below the headline says what.
  if (r.imported + r.updated === 0 && changeCount(r) > 0) return "Every book is in the library already."
  if (r.imported + r.updated === 0) return nothingChangedHeadline(r)
  return r.dry_run ? conditionalHeadline(r) : pastHeadline(r)
}

/** "a, b and c" */
function join(parts: string[]): string {
  return parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
}

function toneFor(r: ImportResult): Tone {
  const changed = r.imported + r.updated
  if (changed === 0) return r.errors.length > 0 ? "danger" : "neutral"
  return r.errors.length > 0 || r.conflicts.length > 0 ? "warning" : "success"
}

function tilesFor(r: ImportResult): Tile[] {
  const tiles: Tile[] = [
    { key: "imported", label: r.dry_run ? "To add" : "Added", value: r.imported, tone: "success" },
    { key: "updated", label: r.dry_run ? "To update" : "Updated", value: r.updated, tone: "success" },
    { key: "skipped", label: "Skipped", value: r.skipped, tone: "neutral" },
    { key: "conflicts", label: "Conflicts", value: r.conflicts.length, tone: "warning" },
    { key: "errors", label: "Rejected", value: r.errors.length, tone: "danger" },
    { key: "warnings", label: "Warnings", value: r.warnings.length, tone: "warning" },
  ]
  const alwaysShown = new Set<TileKey>(["imported", "updated", "skipped"])
  return tiles.filter((t) => alwaysShown.has(t.key) || t.value > 0)
}

const SETTINGS_LABELS: Record<string, string> = { settings: "settings", providers: "providers", provider_settings: "providers", dashboards: "dashboards" }

function settingsNoteFor(r: ImportResult): string | null {
  const parts = Object.entries(r.settings_imported ?? {})
    .filter(([, n]) => n > 0)
    .map(([key, n]) => `${SETTINGS_LABELS[key] ?? key.replaceAll("_", " ")} (${n})`)
  return parts.length ? `${r.dry_run ? "Would also restore" : "Also restored"} ${join(parts)}.` : null
}

function wishlistNoteFor(r: ImportResult): string | null {
  const w = r.wishlist
  if (!w) return null
  const verbs = r.dry_run ? ["would add", "would update", "would skip"] : ["added", "updated", "skipped"]
  const parts = [w.imported, w.updated, w.skipped].flatMap((n, i) => (n > 0 ? [`${verbs[i]} ${n}`] : []))
  if (parts.length === 0) return null
  const [first, ...rest] = parts
  return `Wishlist: ${[first, ...rest.map((p) => p.replace(/^would /, ""))].join(", ")}.`
}

/** Books or wishes added or updated: an import that changes nothing is not worth confirming. */
export function changeCount(result: ImportResult): number {
  return result.imported + result.updated + (result.wishlist?.imported ?? 0) + (result.wishlist?.updated ?? 0)
}

export function summariseImport(result: ImportResult): ImportSummary {
  const nothingToDo = changeCount(result) === 0
  return { headline: headlineFor(result), tone: toneFor(result), tiles: tilesFor(result), nothingToDo, settingsNote: settingsNoteFor(result), wishlistNote: wishlistNoteFor(result) }
}

export interface PreviewRow {
  line: number
  title: string
  authors: string
  barcode: string | null
  action: ImportAction
}

export function previewRows(result: ImportResult): PreviewRow[] {
  return (result.items_preview ?? [])
    .map((item) => ({ line: item.line, title: item.title, authors: item.authors.join(", ") || "Unknown author", barcode: item.barcode, action: item.action }))
    .sort((a, b) => a.line - b.line)
}

const ACTION_LABELS: Record<ImportAction, string> = { import: "Add", update: "Update", skip: "Skip" }
export const actionLabel = (action: ImportAction) => ACTION_LABELS[action]

const lineLabel = (line: number | null) => (line === null ? "Record" : `Line ${line}`)

/** A plain-text report the owner can keep or send along when something needs fixing at the source. */
export function errorReportText(result: ImportResult, fileName: string, when: Date = new Date()): string {
  const out = [`Codex import report`, `File: ${fileName}`, `Date: ${when.toISOString()}`, result.dry_run ? "Mode: dry run (nothing was changed)" : "Mode: import", ""]
  if (result.errors.length) out.push(`Rejected records (${result.errors.length})`, ...result.errors.map((e) => `${lineLabel(e.line)}: ${e.message}`), "")
  if (result.warnings.length) out.push(`Warnings (${result.warnings.length})`, ...result.warnings.map((w) => `${lineLabel(w.line)}: ${w.message}`), "")
  if (result.conflicts.length) {
    out.push(`Conflicts (${result.conflicts.length})`)
    out.push(...result.conflicts.map((c) => `${c.title} - ${c.reason}${c.existing_id ? ` (existing book ${c.existing_id})` : ""}`), "")
  }
  return out.join("\n").trimEnd() + "\n"
}
