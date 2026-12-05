"use client"

import { AlertTriangle, CheckCircle2, Download, Info, XCircle } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { ImportAction, ImportResult } from "@/lib/api/schemas"
import { pluralize } from "@/lib/format"
import { localDateStamp } from "@/lib/time"
import { cn } from "@/lib/utils"
import { previewCovers } from "../archive/archive-info"
import { actionLabel, errorReportText, previewRows, summariseImport, type Tone } from "./import-result"

const TONE_STYLE: Record<Tone, string> = {
  success: "border-forest/60 bg-forest/8",
  warning: "border-brass/70 bg-brass/10",
  danger: "border-destructive/60 bg-destructive/8",
  neutral: "border-border bg-muted/50",
}
const TONE_ICON: Record<Tone, typeof Info> = { success: CheckCircle2, warning: AlertTriangle, danger: XCircle, neutral: Info }
const TILE_TEXT: Record<Tone, string> = { success: "text-forest", warning: "text-brass-text", danger: "text-destructive", neutral: "text-foreground" }
const ACTION_BADGE: Record<ImportAction, "forest" | "brass" | "outline"> = { import: "forest", update: "brass", skip: "outline" }

/** Headline + counts for a dry run or a finished import. */
export function ResultSummary({ result }: { result: ImportResult }) {
  const summary = useMemo(() => summariseImport(result), [result])
  const Icon = TONE_ICON[summary.tone]
  return (
    <section className={cn("grid grid-cols-1 gap-4 border p-4", TONE_STYLE[summary.tone])} aria-label={result.dry_run ? "Preview result" : "Import result"}>
      <p className="flex items-start gap-2 font-display text-lg leading-snug" role="status">
        <Icon className="mt-1 size-5 shrink-0" aria-hidden="true" />
        {summary.headline}
      </p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {summary.tiles.map((tile) => (
          <div key={tile.key} className="border border-border bg-paper-raised px-3 py-2">
            <dt className="eyebrow">{tile.label}</dt>
            <dd className={cn("font-display text-2xl tabular-nums", TILE_TEXT[tile.tone])}>{tile.value}</dd>
          </div>
        ))}
      </dl>
      {summary.settingsNote && <p className="text-sm">{summary.settingsNote}</p>}
      {summary.wishlistNote && <p className="text-sm">{summary.wishlistNote}</p>}
    </section>
  )
}

function useCovers(file: File | null, lines: readonly number[], enabled: boolean) {
  const [covers, setCovers] = useState<Map<number, string>>(new Map())
  const key = lines.join(",")
  useEffect(() => {
    if (!file || !enabled || lines.length === 0) return
    let live = true
    let urls: string[] = []
    previewCovers(file, lines, 24).then(
      (found) => {
        urls = [...found.values()]
        if (live) setCovers(found)
        else urls.forEach((u) => URL.revokeObjectURL(u))
      },
      () => undefined,
    )
    return () => {
      live = false
      urls.forEach((u) => URL.revokeObjectURL(u))
      setCovers(new Map())
    }
    // `key` stands for `lines`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, enabled, key])
  return covers
}

const ROW_LIMIT = 200

/** What each record in the file would do, with covers read from the archive itself (a dry run returns none). */
export function PreviewTable({ result, file, showCovers }: { result: ImportResult; file: File | null; showCovers: boolean }) {
  const rows = useMemo(() => previewRows(result), [result])
  const shown = rows.slice(0, ROW_LIMIT)
  const covers = useCovers(file, shown.slice(0, 24).map((r) => r.line), showCovers)
  if (rows.length === 0) return null
  return (
    <section aria-label="Records in the file" className="grid grid-cols-1 gap-2">
      <h3 className="font-display text-base font-medium">Records in the file</h3>
      <div className="max-h-96 overflow-auto border border-border" role="region" aria-label="Preview table" tabIndex={0}>
        <table className="w-full min-w-[32rem] text-left text-sm">
          <thead className="sticky top-0 bg-muted text-xs">
            <tr>
              <th scope="col" className="w-14 px-3 py-2 font-medium">Line</th>
              <th scope="col" className="px-3 py-2 font-medium">Book</th>
              <th scope="col" className="hidden px-3 py-2 font-medium sm:table-cell">Barcode</th>
              <th scope="col" className="w-24 px-3 py-2 font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.map((row) => (
              <tr key={row.line}>
                <td className="px-3 py-2 tabular-nums text-muted-foreground">{row.line}</td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-3">
                    {covers.has(row.line) ? (
                      // eslint-disable-next-line @next/next/no-img-element -- object URL of a file the owner picked
                      <img src={covers.get(row.line)} alt="" className="h-12 w-8 shrink-0 object-cover shadow-paper" />
                    ) : null}
                    <div className="min-w-0">
                      <p className="truncate font-medium">{row.title}</p>
                      <p className="truncate text-xs text-muted-foreground">{row.authors}</p>
                    </div>
                  </div>
                </td>
                <td className="hidden px-3 py-2 font-mono text-xs sm:table-cell">{row.barcode ?? ""}</td>
                <td className="px-3 py-2">
                  <Badge variant={ACTION_BADGE[row.action]}>{actionLabel(row.action)}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > ROW_LIMIT && <p className="text-xs text-muted-foreground">Showing the first {ROW_LIMIT} of {pluralize(rows.length, "record")}.</p>}
    </section>
  )
}

function IssueList({ title, tone, items }: { title: string; tone: "warning" | "danger"; items: { key: string; where: string; message: string }[] }) {
  if (items.length === 0) return null
  return (
    <section className="grid grid-cols-1 gap-1.5" aria-label={title}>
      <h3 className={cn("font-display text-base font-medium", tone === "danger" ? "text-destructive" : "text-brass-text")}>
        {title} ({items.length})
      </h3>
      <ul className="max-h-56 divide-y divide-border overflow-auto border border-border text-sm" tabIndex={0} aria-label={`${title} list`}>
        {items.map((item) => (
          <li key={item.key} className="flex gap-3 px-3 py-2">
            <span className="w-16 shrink-0 text-xs text-muted-foreground tabular-nums">{item.where}</span>
            <span className="min-w-0 break-words">{item.message}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

const where = (line: number | null) => (line === null ? "Record" : `Line ${line}`)

/** Conflicts, rejected records and warnings, with a downloadable plain-text report. */
export function IssueReport({ result, fileName }: { result: ImportResult; fileName: string }) {
  const hasIssues = result.errors.length + result.warnings.length + result.conflicts.length > 0
  if (!hasIssues) return null
  const download = () => {
    const url = URL.createObjectURL(new Blob([errorReportText(result, fileName)], { type: "text/plain;charset=utf-8" }))
    const link = Object.assign(document.createElement("a"), { href: url, download: `codex-import-report-${localDateStamp()}.txt` })
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
  return (
    <div className="grid grid-cols-1 gap-4">
      <IssueList title="Rejected records" tone="danger" items={result.errors.map((e, i) => ({ key: `e${i}`, where: where(e.line), message: e.message }))} />
      <IssueList title="Conflicts" tone="warning" items={result.conflicts.map((c, i) => ({ key: `c${i}`, where: "Existing", message: `${c.title}: ${c.reason}` }))} />
      <IssueList title="Warnings" tone="warning" items={result.warnings.map((w, i) => ({ key: `w${i}`, where: where(w.line), message: w.message }))} />
      <div>
        <Button type="button" variant="outline" size="sm" onClick={download}>
          <Download aria-hidden="true" /> Download report
        </Button>
      </div>
    </div>
  )
}
