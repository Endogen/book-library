"use client"

import { AlertCircle, ArrowRight, BookCheck, CircleSlash, CopyCheck, Loader2, PenLine, RotateCw, Trash2 } from "lucide-react"
import { useState } from "react"
import { GeneratedCover } from "@/components/codex/GeneratedCover"
import { Button } from "@/components/ui/button"
import { formatIsbn13 } from "@/lib/isbn"
import { pluralize } from "@/lib/format"
import { cn } from "@/lib/utils"
import { savable, summarize, type BatchAction, type BatchItem, type BatchStatus } from "./batch-store"

const STATUS: Record<BatchStatus, { label: string; tone: string; icon: typeof BookCheck }> = {
  looking: { label: "Looking up", tone: "border-border text-muted-foreground", icon: Loader2 },
  found: { label: "Found", tone: "border-forest/50 bg-forest/10", icon: BookCheck },
  missing: { label: "No match", tone: "border-border bg-muted text-muted-foreground", icon: CircleSlash },
  duplicate: { label: "Already owned", tone: "border-warning/60 bg-warning/10", icon: CopyCheck },
  failed: { label: "Lookup failed", tone: "border-destructive/40 bg-destructive/5", icon: AlertCircle },
  saving: { label: "Saving", tone: "border-brass/60 bg-brass/10", icon: Loader2 },
  saved: { label: "Saved", tone: "border-forest bg-forest/15", icon: BookCheck },
  error: { label: "Save failed", tone: "border-destructive/40 bg-destructive/5", icon: AlertCircle },
}

export function StatusChip({ status, title }: { status: BatchStatus; title?: string | null }) {
  const { label, tone, icon: Icon } = STATUS[status]
  return (
    <span title={title ?? undefined} data-status={status} className={cn("inline-flex items-center gap-1 border px-1.5 py-0.5 text-xs", tone)}>
      <Icon className={cn("size-3", (status === "looking" || status === "saving") && "animate-spin")} aria-hidden="true" />
      {label}
    </span>
  )
}

function Thumb({ item }: { item: BatchItem }) {
  const [failed, setFailed] = useState(false)
  const url = item.candidate?.cover_url
  return (
    <div className="relative aspect-[2/3] w-10 shrink-0 overflow-hidden border border-rule-strong bg-muted">
      {url && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote provider cover thumbnail
        <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} className="size-full object-cover" />
      ) : (
        <GeneratedCover book={{ title: item.candidate?.title ?? "?", authors: [], spine_color: null }} />
      )}
    </div>
  )
}

const headline = (item: BatchItem) => item.candidate?.title ?? (item.status === "looking" ? formatIsbn13(item.code) : "Unknown book")

function RowActions({ item, dispatch, onEdit }: { item: BatchItem; dispatch: (a: BatchAction) => void; onEdit?: (code: string) => void }) {
  const idle = item.status !== "saved" && item.status !== "saving"
  return (
    <div className="flex shrink-0 items-center">
      {item.status === "failed" && (
        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Retry ${item.code}`} onClick={() => dispatch({ type: "retry", code: item.code })}>
          <RotateCw />
        </Button>
      )}
      {onEdit && idle && (
        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Review ${headline(item)} before saving`} onClick={() => onEdit(item.code)}>
          <PenLine />
        </Button>
      )}
      {item.status !== "saving" && (
        <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${headline(item)} from the pile`} onClick={() => dispatch({ type: "remove", code: item.code })}>
          <Trash2 />
        </Button>
      )}
    </div>
  )
}

export function BatchRow({ item, dispatch, onEdit, compact }: { item: BatchItem; dispatch: (a: BatchAction) => void; onEdit?: (code: string) => void; compact?: boolean }) {
  return (
    <li className="flex items-center gap-3 border border-border bg-card px-3 py-2" data-code={item.code} data-testid="batch-item">
      <Thumb item={item} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{headline(item)}</p>
        <p className="truncate font-mono text-xs text-muted-foreground">
          {item.candidate && item.candidate.authors.length > 0 && !compact ? `${item.candidate.authors.join(", ")} · ` : ""}
          {formatIsbn13(item.code)}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <StatusChip status={item.status} title={item.message} />
          {item.message && !compact && <span className="truncate text-xs text-muted-foreground">{item.message}</span>}
        </div>
      </div>
      <RowActions item={item} dispatch={dispatch} onEdit={onEdit} />
    </li>
  )
}

/** Compact queue under the camera while batch scanning. */
export function BatchTray({ items, dispatch, onReview }: { items: BatchItem[]; dispatch: (a: BatchAction) => void; onReview: () => void }) {
  const counts = summarize(items)
  const ready = savable(items).length
  return (
    <section aria-label="Scanned books" className="mt-4 space-y-3" data-testid="batch-tray">
      <div className="flex items-center justify-between gap-3">
        <h2 className="eyebrow">
          Your pile <span className="numeric text-foreground">{items.length}</span>
          {counts.looking > 0 && <span className="ml-2 normal-case">· {counts.looking} looking up</span>}
        </h2>
        <Button type="button" size="sm" variant="brass" disabled={items.length === 0} onClick={onReview}>
          Review and save{ready > 0 ? ` (${ready})` : ""} <ArrowRight aria-hidden="true" />
        </Button>
      </div>
      {items.length === 0 ? (
        <p className="border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">Scan a barcode to start the pile. Each book is looked up and queued here.</p>
      ) : (
        <ul className="max-h-72 space-y-2 overflow-y-auto" aria-live="polite">
          {items.slice(0, 20).map((item) => (
            <BatchRow key={item.code} item={item} dispatch={dispatch} compact />
          ))}
        </ul>
      )}
    </section>
  )
}

function reviewSummary(total: number, ready: number, counts: ReturnType<typeof summarize>): string {
  if (total === 0) return "The pile is empty."
  const parts = [`${pluralize(ready, "book")} ready to save`]
  if (counts.duplicate) parts.push(`${counts.duplicate} already owned`)
  if (counts.missing) parts.push(`${counts.missing} without a match`)
  if (counts.saved) parts.push(`${counts.saved} saved`)
  return `${parts.join(", ")}.`
}

/** Full review of the pile with "save all". */
export function BatchReview({ items, dispatch, onSaveAll, onEdit, onContinueScanning, saving }: { items: BatchItem[]; dispatch: (a: BatchAction) => void; onSaveAll: () => void; onEdit: (code: string) => void; onContinueScanning: () => void; saving: boolean }) {
  const counts = summarize(items)
  const ready = savable(items).length
  const allDone = items.length > 0 && counts.saved === items.length
  return (
    <div className="space-y-5" data-testid="batch-review">
      <p role="status" className="text-sm text-muted-foreground">
        {reviewSummary(items.length, ready, counts)}
      </p>
      <ul className="space-y-2">
        {items.map((item) => (
          <BatchRow key={item.code} item={item} dispatch={dispatch} onEdit={onEdit} />
        ))}
      </ul>
      <div className="flex flex-col gap-2 sm:flex-row">
        {!allDone && (
          <Button size="lg" variant="brass" className="min-h-12" disabled={ready === 0 || saving || counts.looking > 0} onClick={onSaveAll}>
            {saving && <Loader2 className="animate-spin" aria-hidden="true" />} Save {ready > 0 ? pluralize(ready, "book") : "all"}
          </Button>
        )}
        <Button size="lg" variant="outline" className="min-h-12" onClick={onContinueScanning}>
          Keep scanning
        </Button>
        {counts.saved > 0 && (
          <Button size="lg" variant="ghost" className="min-h-12" onClick={() => dispatch({ type: "clear-saved" })}>
            Clear saved
          </Button>
        )}
      </div>
    </div>
  )
}
