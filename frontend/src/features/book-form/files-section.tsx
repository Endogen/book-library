"use client"

import { useQueryClient } from "@tanstack/react-query"
import { FileText, Loader2, Trash2, Upload, X } from "lucide-react"
import { useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent } from "react"
import { Button } from "@/components/ui/button"
import { booksApi } from "@/lib/api/resources"
import { invalidateBooks } from "@/lib/api/hooks"
import type { BookFileMeta } from "@/lib/api/schemas/book"
import { formatBytes } from "@/lib/format"
import { isAbort, sizeProblem, uploadFile } from "@/lib/upload"
import { cn } from "@/lib/utils"

const ACCEPT = ".epub,.pdf,.txt,.md,.markdown,.html,.htm,.cbz,application/epub+zip,application/pdf,text/plain,text/markdown,text/html"

export interface QueuedFile {
  key: string
  file: File
}

interface Transfer {
  key: string
  name: string
  size: number
  fraction: number | null
  error: string | null
  controller: AbortController
}

interface FilesSectionProps {
  /** Set when the book exists (edit page): uploads start immediately. */
  bookId?: string
  existing?: BookFileMeta[]
  /** Create mode: files wait here until the book has been saved. */
  queue?: QueuedFile[]
  onQueueChange?: (queue: QueuedFile[]) => void
  /** Tells the form while an upload is running, so leaving the page (or saving) cannot silently kill it. */
  onUploadingChange?: (uploading: boolean) => void
}

function Dropzone({ onFiles }: { onFiles: (files: File[]) => void }) {
  const id = useId()
  const [over, setOver] = useState(false)
  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    onFiles([...event.dataTransfer.files])
  }
  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    onFiles([...(event.target.files ?? [])])
    event.target.value = ""
  }
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn("flex flex-col items-center gap-3 border border-dashed border-rule-strong bg-sunken/50 px-4 py-6 text-center transition-colors", over && "border-brass bg-brass/10")}
    >
      <Upload className="size-7 text-brass-text" strokeWidth={1.25} aria-hidden="true" />
      <p className="text-sm text-muted-foreground">Drop an EPUB, PDF, text or Markdown file here.</p>
      <input id={id} type="file" multiple accept={ACCEPT} className="sr-only" onChange={onPick} data-testid="digital-file-input" />
      <Button type="button" variant="outline" nativeButton={false} render={<label htmlFor={id} />} className="cursor-pointer">
        Choose files
      </Button>
    </div>
  )
}

function Row({ icon, name, meta, action, progress, error }: { icon?: React.ReactNode; name: string; meta: string; action: React.ReactNode; progress?: number | null; error?: string | null }) {
  return (
    <li className="space-y-1.5 border border-border bg-paper-raised px-3 py-2">
      <div className="flex items-center gap-3">
        {icon ?? <FileText className="size-5 shrink-0 text-brass-text" aria-hidden="true" />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="text-xs text-muted-foreground">{meta}</p>
        </div>
        {action}
      </div>
      {progress !== undefined && (
        <div role="progressbar" aria-label={`Uploading ${name}`} aria-valuenow={progress === null ? undefined : Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-full bg-muted">
          <div className="h-full bg-brass transition-[width] duration-150" style={{ width: `${Math.round((progress ?? 0.1) * 100)}%` }} />
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </li>
  )
}

/** Digital copies: queued until save when creating, uploaded immediately (with progress and cancel) when editing. */
export function FilesSection({ bookId, existing = [], queue = [], onQueueChange, onUploadingChange }: FilesSectionProps) {
  const qc = useQueryClient()
  const [transfers, setTransfers] = useState<Transfer[]>([])
  const uploading = transfers.some((t) => !t.error)
  useEffect(() => onUploadingChange?.(uploading), [uploading, onUploadingChange])
  const [removing, setRemoving] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const counter = useRef(0)

  const patch = (key: string, change: Partial<Transfer>) => setTransfers((all) => all.map((t) => (t.key === key ? { ...t, ...change } : t)))

  const start = async (file: File) => {
    const key = `t${++counter.current}`
    const controller = new AbortController()
    setTransfers((all) => [...all, { key, name: file.name, size: file.size, fraction: 0, error: null, controller }])
    try {
      await uploadFile({ path: `/books/${bookId}/files`, file, signal: controller.signal, onProgress: (p) => patch(key, { fraction: p.fraction }) })
      setTransfers((all) => all.filter((t) => t.key !== key))
      await invalidateBooks(qc)
    } catch (error) {
      if (isAbort(error)) setTransfers((all) => all.filter((t) => t.key !== key))
      else patch(key, { fraction: null, error: error instanceof Error ? error.message : "Upload failed" })
    }
  }

  const onFiles = (files: File[]) => {
    const accepted: File[] = []
    const bad = files.map((f) => sizeProblem(f)).find(Boolean) ?? null
    setProblem(bad)
    for (const f of files) if (!sizeProblem(f)) accepted.push(f)
    if (bookId) accepted.forEach((f) => void start(f))
    else onQueueChange?.([...queue, ...accepted.map((file) => ({ key: `q${++counter.current}`, file }))])
  }

  const remove = async (file: BookFileMeta) => {
    setRemoving(file.id)
    setProblem(null)
    try {
      await booksApi.removeFile(file.id)
      await invalidateBooks(qc)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The file could not be removed.")
    } finally {
      setRemoving(null)
    }
  }

  return (
    <div className="space-y-4">
      {!bookId && <p className="text-sm text-muted-foreground">Digital copies are attached right after the book is saved.</p>}
      <Dropzone onFiles={onFiles} />
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <ul className="space-y-2" aria-label="Digital copies">
        {existing.map((f) => (
          <Row
            key={f.id}
            name={f.filename}
            meta={`${f.kind.toUpperCase()} · ${formatBytes(f.size_bytes)}`}
            action={
              <Button type="button" size="icon-sm" variant="ghost" aria-label={`Delete ${f.filename}`} disabled={removing === f.id} onClick={() => void remove(f)}>
                {removing === f.id ? <Loader2 className="animate-spin" /> : <Trash2 />}
              </Button>
            }
          />
        ))}
        {transfers.map((t) => (
          <Row
            key={t.key}
            name={t.name}
            meta={t.error ? "Failed" : `${formatBytes(t.size)} · ${t.fraction === null ? "uploading" : `${Math.round(t.fraction * 100)}%`}`}
            progress={t.error ? undefined : t.fraction}
            error={t.error}
            action={
              <Button type="button" size="icon-sm" variant="ghost" aria-label={t.error ? `Dismiss ${t.name}` : `Cancel ${t.name}`} onClick={() => (t.controller.abort(), setTransfers((all) => all.filter((x) => x.key !== t.key)))}>
                <X />
              </Button>
            }
          />
        ))}
        {queue.map((q) => (
          <Row
            key={q.key}
            name={q.file.name}
            meta={`${formatBytes(q.file.size)} · waiting for save`}
            action={
              <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove ${q.file.name}`} onClick={() => onQueueChange?.(queue.filter((x) => x.key !== q.key))}>
                <X />
              </Button>
            }
          />
        ))}
      </ul>
    </div>
  )
}
