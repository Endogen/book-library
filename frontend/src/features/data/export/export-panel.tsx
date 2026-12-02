"use client"

import { Download, Library, ListChecks, X } from "lucide-react"
import { useSearchParams } from "next/navigation"
import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { SelectionItem } from "@/features/bulk/export-selection"
import { FieldGroup, ChoiceGroup, type Choice } from "@/features/settings/ui"
import type { ExportRequest } from "@/lib/api/transfer"
import { formatBytes, pluralize } from "@/lib/format"
import { ToggleRow } from "../toggle-row"
import { BookPicker } from "./book-picker"
import { estimateExportBytes, type LastExport } from "./export-estimate"
import { ExportOutcome } from "./export-outcome"
import { useExportRun } from "./use-export-run"
import { useLastExport } from "./use-last-export"
import { useExportSelection } from "./use-export-selection"
import { useLibraryCounts } from "./use-library-counts"

type Scope = "all" | "selection"

const SCOPES: readonly Choice<Scope>[] = [
  { value: "all", label: "Whole collection", hint: "Every book, plus your settings and providers", glyph: <Library className="size-5 text-brass-text" aria-hidden="true" /> },
  { value: "selection", label: "Selected books", hint: "Only the books you choose", glyph: <ListChecks className="size-5 text-brass-text" aria-hidden="true" /> },
]

function SelectionList({ items, onRemove, onClear }: { items: readonly SelectionItem[]; onRemove: (id: string) => void; onClear: () => void }) {
  if (items.length === 0) return <p className="border border-dashed border-border p-4 text-sm text-muted-foreground">No books chosen yet. Tick some below, or select books in your collection and choose Export.</p>
  return (
    <div className="grid grid-cols-1 gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium" aria-live="polite">
          {pluralize(items.length, "book")} chosen
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={onClear}>
          Clear all
        </Button>
      </div>
      <ul className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto" aria-label="Chosen books">
        {items.slice(0, 200).map((item) => (
          <li key={item.id} className="flex max-w-full items-center gap-1 border border-border bg-muted/60 py-0.5 pr-0.5 pl-2 text-xs">
            <span className="truncate">{item.title}</span>
            <button type="button" onClick={() => onRemove(item.id)} aria-label={`Remove ${item.title}`} className="grid size-6 shrink-0 place-items-center hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:size-8">
              <X className="size-3" aria-hidden="true" />
            </button>
          </li>
        ))}
        {items.length > 200 && <li className="self-center text-xs text-muted-foreground">and {items.length - 200} more</li>}
      </ul>
    </div>
  )
}

function useEstimate(scope: Scope, items: readonly SelectionItem[], files: boolean, images: boolean, last: LastExport | null) {
  const counts = useLibraryCounts()
  return useMemo(() => {
    if (scope === "all") {
      if (!counts.data) return null
      return { books: counts.data.books, bytes: estimateExportBytes({ books: counts.data.books, withFile: counts.data.withFile, withCover: null, includeFiles: files, includeImages: images, reference: last }) }
    }
    const withFile = items.filter((i) => i.has_file).length
    const withCover = items.filter((i) => i.cover_image_id).length
    return { books: items.length, bytes: estimateExportBytes({ books: items.length, withFile, withCover, includeFiles: files, includeImages: images, reference: last }) }
  }, [scope, items, files, images, last, counts.data])
}

function initialScope(param: string | null, ids: string | null, handoffCount: number): Scope {
  return param === "selection" || ids || handoffCount > 0 ? "selection" : "all"
}

export function ExportPanel() {
  const params = useSearchParams()
  const selection = useExportSelection(params.get("ids"))
  const [scope, setScope] = useState<Scope>(() => initialScope(params.get("scope"), params.get("ids"), selection.items.length))
  const [files, setFiles] = useState(true)
  const [images, setImages] = useState(true)
  const last = useLastExport()
  const { run, start, cancel, reset } = useExportRun()
  const estimate = useEstimate(scope, selection.items, files, images, last)
  const chosen = useMemo(() => new Set(selection.items.map((i) => i.id)), [selection.items])

  const running = run.status === "running"
  const empty = scope === "selection" && selection.items.length === 0
  const request: ExportRequest = { include_files: files, include_images: images, ...(scope === "selection" ? { ids: selection.items.map((i) => i.id) } : {}) }

  return (
    <div className="grid grid-cols-1 gap-8">
      <FieldGroup title="What to export" description="A .codex file is a single archive you can import into any Codex library.">
        <ChoiceGroup name="export-scope" label="Export scope" value={scope} options={SCOPES} onChange={setScope} className="sm:grid-cols-2" />
        {scope === "selection" && (
          <div className="grid grid-cols-1 gap-4">
            {selection.loadingFromUrl && <p className="text-sm text-muted-foreground">Loading the books from the link…</p>}
            <SelectionList items={selection.items} onRemove={selection.remove} onClear={selection.clear} />
            <BookPicker selected={chosen} onAdd={selection.add} onRemove={selection.remove} />
          </div>
        )}
      </FieldGroup>

      <FieldGroup title="What to include" description="Covers and digital copies make up most of the file size.">
        <div className="grid grid-cols-1 gap-3">
          <ToggleRow label="Cover images" description="Needed for a faithful restore." checked={images} onChange={setImages} disabled={running} />
          <ToggleRow label="Digital copies" description="EPUB, PDF and other files attached to books. Leave off for a small, metadata-only archive." checked={files} onChange={setFiles} disabled={running} />
        </div>
      </FieldGroup>

      <FieldGroup title="Download">
        <p className="text-sm" aria-live="polite">
          {estimate ? (
            <>
              <strong className="font-medium">{pluralize(estimate.books, "book")}</strong>, about <strong className="font-medium tabular-nums">{formatBytes(estimate.bytes)}</strong>
              <span className="text-muted-foreground"> (an estimate{last ? ", refined from your last export" : ""})</span>
            </>
          ) : (
            <span className="text-muted-foreground">Counting your books…</span>
          )}
        </p>
        <div>
          <Button type="button" size="lg" onClick={() => start(request, estimate?.books ?? 0)} disabled={running || empty}>
            {running ? <Spinner /> : <Download aria-hidden="true" />} Download .codex
          </Button>
          {empty && <p className="mt-2 text-xs text-muted-foreground">Choose at least one book first.</p>}
        </div>
        <ExportOutcome run={run} onCancel={cancel} onReset={reset} />
      </FieldGroup>
    </div>
  )
}
