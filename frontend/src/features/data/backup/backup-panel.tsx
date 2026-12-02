"use client"

import { DatabaseBackup, Terminal } from "lucide-react"
import { CodeSnippet } from "@/components/codex/CodeSnippet"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { FieldGroup } from "@/features/settings/ui"
import { formatBytes, pluralize } from "@/lib/format"
import type { LastExport } from "../export/export-estimate"
import { ExportResultBlock, ExportProgressBlock } from "../export/export-outcome"
import { useExportRun } from "../export/use-export-run"
import { useLastExport } from "../export/use-last-export"

const CLI = `# Everything: books, covers, digital copies, settings
uv run python -m booklib.transfer export backup.codex

# Check a backup without changing anything
uv run python -m booklib.transfer import backup.codex --dry-run

# Restore it (add --include-settings to bring settings and providers back too)
uv run python -m booklib.transfer import backup.codex --include-settings`

function lastExportText(last: LastExport | null): string {
  if (!last) return "No export has been made from this browser yet."
  const when = new Date(last.at).toLocaleString("en", { dateStyle: "long", timeStyle: "short" })
  const what = last.scope === "all" ? "whole collection" : pluralize(last.books, "selected book")
  return `Last export: ${when}, ${what}, ${formatBytes(last.bytes)}.`
}

/** One click to a complete backup, plus the command-line way for libraries too big for a browser download. */
export function BackupPanel() {
  const last = useLastExport()
  const { run, start, cancel, reset } = useExportRun()
  const running = run.status === "running"

  return (
    <div className="grid grid-cols-1 gap-8">
      <FieldGroup title="Back up everything" description="A single .codex file with every book, cover and digital copy, plus your settings and providers (never secrets). Keep it somewhere safe.">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {lastExportText(last)}
        </p>
        <div>
          <Button type="button" size="lg" onClick={() => start({ include_files: true, include_images: true }, 0)} disabled={running}>
            {running ? <Spinner /> : <DatabaseBackup aria-hidden="true" />} Back up now
          </Button>
        </div>
        {run.status === "running" && <ExportProgressBlock progress={run.progress} onCancel={cancel} />}
        {run.status === "done" && <ExportResultBlock run={run} onReset={reset} />}
        {run.status === "error" && (
          <p role="alert" className="text-sm text-destructive">
            The backup did not finish: {run.message}
          </p>
        )}
        {run.status === "cancelled" && (
          <p role="status" className="text-sm text-muted-foreground">
            Backup cancelled. Nothing was saved.
          </p>
        )}
      </FieldGroup>

      <FieldGroup
        title="From the command line"
        description="For large libraries, or scheduled backups, run these on the machine that hosts Codex. They read the database directly, so there is no browser download to hold in memory."
      >
        <CodeSnippet code={CLI} label="Backup commands" />
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Terminal className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          Run them from the backend folder. Importing is idempotent, so restoring over an existing library never duplicates books.
        </p>
      </FieldGroup>
    </div>
  )
}
