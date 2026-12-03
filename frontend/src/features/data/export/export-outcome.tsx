"use client"

import { CheckCircle2 } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import type { TransferProgress } from "@/lib/api/transfer"
import { formatBytes, pluralize } from "@/lib/format"
import { summariseManifest } from "../archive/archive-info"
import type { ExportRun } from "./use-export-run"

/** "2.0 KB of 4.0 KB", or "123 of 800 books" when the run counts something other than bytes. */
function progressText(progress: TransferProgress | null, unit: string | undefined): string {
  if (!progress) return "Preparing the archive…"
  if (!unit) return `${formatBytes(progress.loaded)}${progress.total ? ` of ${formatBytes(progress.total)}` : ""}`
  return progress.total === null ? pluralize(progress.loaded, unit) : `${progress.loaded} of ${pluralize(progress.total, unit)}`
}

export function ExportProgressBlock({ progress, onCancel, unit }: { progress: TransferProgress | null; onCancel: () => void; unit?: string }) {
  const percent = progress?.total ? Math.min(100, Math.round((progress.loaded / progress.total) * 100)) : null
  return (
    <div className="grid grid-cols-1 gap-2 border border-border bg-muted/40 p-4">
      <p className="sr-only" role="status">
        Preparing your export
      </p>
      <Progress value={percent} aria-label="Export progress" className="gap-2" />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="tabular-nums">
          {progressText(progress, unit)}
        </span>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

export function ExportResultBlock({ run, onReset }: { run: Extract<ExportRun, { status: "done" }>; onReset: () => void }) {
  const summary = run.manifest ? summariseManifest(run.manifest, run.bytes) : null
  return (
    <Alert role="status" className="border-forest/60 bg-forest/8">
      <CheckCircle2 className="text-forest" aria-hidden="true" />
      <AlertTitle>Export saved as {run.filename}</AlertTitle>
      <AlertDescription className="grid grid-cols-1 gap-2">
        <span>{summary?.headline ?? `${formatBytes(run.bytes)} downloaded.`}</span>
        {summary && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-xs">
            {summary.facts.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="eyebrow">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <span>
          <Button type="button" variant="outline" size="sm" onClick={onReset}>
            Export again
          </Button>
        </span>
      </AlertDescription>
    </Alert>
  )
}

const capitalised = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

/** Every state of an export run (or a backup, which is the same run under another name). `unit` makes the progress count items instead of bytes. */
export function ExportOutcome({ run, onCancel, onReset, noun = "export", unit }: { run: ExportRun; onCancel: () => void; onReset: () => void; noun?: string; unit?: string }) {
  if (run.status === "running") return <ExportProgressBlock progress={run.progress} onCancel={onCancel} unit={unit} />
  if (run.status === "done") return <ExportResultBlock run={run} onReset={onReset} />
  if (run.status === "error")
    return (
      <Alert variant="destructive" role="alert">
        <AlertTitle>The {noun} did not finish</AlertTitle>
        <AlertDescription>{run.message}</AlertDescription>
      </Alert>
    )
  if (run.status === "cancelled") return <p className="text-sm text-muted-foreground" role="status">{capitalised(noun)} cancelled. Nothing was saved.</p>
  return null
}
