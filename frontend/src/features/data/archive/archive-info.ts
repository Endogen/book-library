import { z } from "zod"
import { formatBytes, pluralize } from "@/lib/format"
import { listEntries, readEntry, readText, type ZipEntry } from "./zip-reader"

/** `manifest.json` of a `.codex` archive (docs/EXPORT_FORMAT.md). Unknown fields are ignored; "1.3" reads as major 1. */
export const manifestSchema = z.object({
  format: z.string(),
  version: z.union([z.number(), z.string()]).transform((v) => Math.trunc(Number(v))),
  exported_at: z.string(),
  generator: z.string().default(""),
  scope: z.enum(["all", "selection"]),
  counts: z.object({ books: z.number().int(), images: z.number().int().default(0), files: z.number().int().default(0) }),
  include_files: z.boolean().default(true),
  include_images: z.boolean().default(true),
})
export type Manifest = z.infer<typeof manifestSchema>

export async function readManifest(archive: Blob): Promise<Manifest | null> {
  const entries = await listEntries(archive)
  const entry = entries?.find((e) => e.name === "manifest.json")
  const text = entry ? await readText(archive, entry) : null
  if (!text) return null
  try {
    const parsed = manifestSchema.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export interface ManifestSummary {
  headline: string
  facts: [label: string, value: string][]
}

function headlineFor(m: Manifest): string {
  const parts = [pluralize(m.counts.books, "book")]
  if (m.include_images) parts.push(pluralize(m.counts.images, "cover"))
  if (m.include_files) parts.push(pluralize(m.counts.files, "digital copy", "digital copies"))
  if (parts.length === 1) return `${parts[0]} (covers and digital copies left out)`
  if (parts.length === 2) return parts.join(" and ")
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
}

export function summariseManifest(m: Manifest, bytes: number): ManifestSummary {
  return {
    headline: headlineFor(m),
    facts: [
      ["Scope", m.scope === "all" ? "Whole collection (with settings)" : "Selection"],
      ["Size", formatBytes(bytes)],
      ["Format", `codex-library v${m.version}`],
      ["Created", new Date(m.exported_at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })],
    ],
  }
}

const MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" }
const MAX_COVER_BYTES = 2 * 1024 * 1024

function coverRef(line: string | undefined): string | null {
  if (!line) return null
  try {
    const ref = (JSON.parse(line) as { cover_image?: unknown }).cover_image
    return typeof ref === "string" ? ref : null
  } catch {
    return null
  }
}

function extensionOf(entry: ZipEntry): string {
  return entry.name.slice(entry.name.lastIndexOf(".") + 1).toLowerCase()
}

async function loadCover(archive: Blob, entries: ZipEntry[], row: string | undefined): Promise<string | null> {
  const ref = coverRef(row)
  const entry = ref ? entries.find((e) => e.name.startsWith(`${ref}.`)) : undefined
  if (!entry || entry.size > MAX_COVER_BYTES) return null
  const bytes = await readEntry(archive, entry)
  return bytes ? URL.createObjectURL(new Blob([bytes], { type: MIME[extensionOf(entry)] ?? "image/jpeg" })) : null
}

/**
 * Looks inside the file the owner picked and returns object URLs for the covers of the given 1-based
 * `books.jsonl` lines (at most `max`). The caller revokes them. Dry-run answers carry no images, so this is how
 * a preview shows covers without uploading anything twice.
 */
export async function previewCovers(archive: Blob, lines: readonly number[], max: number): Promise<Map<number, string>> {
  const covers = new Map<number, string>()
  const entries = await listEntries(archive)
  const books = entries?.find((e) => e.name === "books.jsonl")
  const text = books ? await readText(archive, books) : null
  if (!entries || !text) return covers
  const rows = text.split("\n")
  for (const line of lines) {
    if (covers.size >= max) break
    const url = await loadCover(archive, entries, rows[line - 1])
    if (url) covers.set(line, url)
  }
  return covers
}
