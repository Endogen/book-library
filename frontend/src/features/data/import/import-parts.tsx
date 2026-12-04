"use client"

import { Check, Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { ChoiceGroup, FieldSelect, type Choice } from "@/components/codex/FormBlocks"
import type { CsvSource, ImportStrategy } from "@/lib/api/schemas"
import type { UploadProgress } from "@/lib/upload"
import { formatBytes } from "@/lib/format"
import { cn } from "@/lib/utils"
import { ToggleRow } from "../toggle-row"
import type { FlowOptions, Phase } from "./import-flow"
import type { ImportKind } from "./file-check"
import { withBase } from "@/lib/base-path"

const STEPS = ["Choose file", "Preview", "Import"] as const

function stepIndex(phase: Phase): number {
  if (phase === "idle" || phase === "ready" || phase === "previewing") return 0
  if (phase === "previewed") return 1
  return 2
}

/** Where the owner is: choose a file, review the dry run, import. */
export function StepIndicator({ phase }: { phase: Phase }) {
  const current = phase === "done" ? STEPS.length : stepIndex(phase)
  return (
    <ol className="flex flex-wrap gap-x-6 gap-y-2" aria-label="Import steps">
      {STEPS.map((label, i) => {
        const done = i < current
        const active = i === current
        return (
          <li key={label} aria-current={active ? "step" : undefined} className={cn("flex items-center gap-2 text-sm", active ? "font-medium" : "text-muted-foreground")}>
            <span className={cn("grid size-6 place-items-center border text-xs tabular-nums", done && "border-forest bg-forest text-primary-foreground", active && "border-brass bg-accent text-foreground")}>
              {done ? <Check className="size-3.5" aria-hidden="true" /> : i + 1}
            </span>
            {label}
            {done && <span className="sr-only"> (done)</span>}
          </li>
        )
      })}
    </ol>
  )
}

const STRATEGIES: readonly Choice<ImportStrategy>[] = [
  { value: "skip", label: "Skip existing", hint: "Books already in the library are left alone" },
  { value: "update", label: "Update existing", hint: "Overwrite matching books with the file's version" },
]

const SOURCES: { value: CsvSource; label: string }[] = [
  { value: "auto", label: "Detect automatically" },
  { value: "goodreads", label: "Goodreads export" },
  { value: "generic", label: "Generic CSV (Codex template)" },
]

interface OptionsProps {
  kind: ImportKind
  options: FlowOptions
  disabled: boolean
  onChange: (patch: Partial<FlowOptions>) => void
}

export function ImportOptionsForm({ kind, options, disabled, onChange }: OptionsProps) {
  return (
    <div className="grid grid-cols-1 gap-4">
      <ChoiceGroup name={`strategy-${kind}`} label="When a book already exists" value={options.strategy} options={STRATEGIES} onChange={(strategy) => onChange({ strategy })} className="sm:grid-cols-2" />
      {kind === "codex" ? (
        <ToggleRow
          label="Also restore settings and providers"
          description="Replaces your library defaults and provider order with the file's. Secrets are never in an archive."
          checked={options.includeSettings}
          onChange={(includeSettings) => onChange({ includeSettings })}
          disabled={disabled}
        />
      ) : (
        <div className="grid grid-cols-1 gap-1.5">
          <label htmlFor="csv-source" className="text-sm font-medium">
            File format
          </label>
          <FieldSelect id="csv-source" value={options.source} options={SOURCES} disabled={disabled} onValueChange={(source) => onChange({ source: source as CsvSource })} />
        </div>
      )}
    </div>
  )
}

interface UploadProgressProps {
  progress: UploadProgress | null
  label: string
  onCancel: () => void
  /**
   * False for the real import: once every byte is sent the server carries on regardless, so a Cancel then
   * would only hide an import that still happens. A dry run changes nothing and stays cancellable throughout.
   */
  cancellableWhileProcessing?: boolean
}

/** Upload progress, then the server-side "processing" wait that has no percentage. */
function progressText(progress: UploadProgress | null): string {
  if (!progress) return "Starting…"
  if (progress.phase === "processing") return "Upload complete. The server is working through it…"
  return progress.fraction === null ? "Uploading…" : `Uploading ${formatBytes(progress.loaded)} of ${formatBytes(progress.total)}`
}

export function UploadProgressBlock({ progress, label, onCancel, cancellableWhileProcessing = true }: UploadProgressProps) {
  const processing = progress?.phase === "processing"
  const cancellable = !processing || cancellableWhileProcessing
  const percent = progress && !processing && progress.fraction !== null ? Math.round(progress.fraction * 100) : null
  const text = progressText(progress)
  return (
    <div className="grid grid-cols-1 gap-2 border border-border bg-muted/40 p-4">
      <p className="sr-only" role="status">
        {label}
      </p>
      <Progress value={percent} aria-label={label} className="gap-2" />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="tabular-nums">{text}</span>
        {cancellable && (
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  )
}

/** The template is a plain GET; the browser downloads it with the owner's session cookie. */
export function TemplateLink() {
  return (
    <a
      href={withBase("/api/v1/import/csv/template")}
      download="codex-import-template.csv"
      className="inline-flex min-h-11 items-center gap-1.5 text-sm text-brass-text underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Download className="size-4" aria-hidden="true" /> Download the CSV template
    </a>
  )
}
