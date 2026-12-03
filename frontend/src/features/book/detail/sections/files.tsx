"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { AlertCircle, BookOpen, Check, Download, File as FileIcon, FileText, ScrollText, Trash2, Upload, X } from "lucide-react"
import { useRef, useState, type DragEvent } from "react"
import { toast } from "sonner"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { useAuth } from "@/lib/api/hooks"
import { qk } from "@/lib/api/keys"
import { booksApi } from "@/lib/api/resources"
import type { Book, BookFileMeta } from "@/lib/api/schemas"
import { formatBytes } from "@/lib/format"
import { cn } from "@/lib/utils"
import { isReadableKind } from "@/features/reader/sources/open"
import { useFileUploads, type UploadItem } from "../use-file-uploads"
import { withBase } from "@/lib/base-path"

const ICON: Record<string, typeof FileText> = { epub: BookOpen, pdf: ScrollText, txt: FileText, md: FileText }

function DeleteFileButton({ file }: { file: BookFileMeta }) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const remove = useMutation({
    mutationFn: () => booksApi.removeFile(file.id),
    onSuccess: async () => {
      setOpen(false)
      await qc.invalidateQueries({ queryKey: qk.books.all })
      toast.success("Digital copy removed", { description: file.filename })
    },
    onError: (e) => toast.error("Could not remove the file", { description: e instanceof Error ? e.message : undefined }),
  })
  return (
    <>
      <Button type="button" variant="ghost" size="icon" onClick={() => setOpen(true)} aria-label={`Delete ${file.filename}`} className="text-muted-foreground hover:text-destructive">
        <Trash2 aria-hidden="true" />
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {file.filename}?</AlertDialogTitle>
            <AlertDialogDescription>The file is removed from the server. The book stays in your collection.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
              {remove.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function FileRow({ book, file, owner }: { book: Book; file: BookFileMeta; owner: boolean }) {
  const Icon = ICON[file.kind] ?? FileIcon
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <span className="grid size-11 shrink-0 place-items-center border border-border bg-sunken text-brass-text">
        <Icon className="size-5" strokeWidth={1.5} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="truncate text-sm font-medium" title={file.filename}>
          {file.filename}
        </p>
        <p className="numeric text-xs text-muted-foreground">
          <span className="font-semibold tracking-wider uppercase">{file.kind}</span> · {formatBytes(file.size_bytes)}
        </p>
      </div>
      <div className="flex items-center gap-1.5">
        {isReadableKind(file.kind) && (
          <a href={withBase(`/books/${book.id}/read?file=${encodeURIComponent(file.id)}`)} className={buttonVariants({ variant: "brass", size: "sm" })}>
            <ScrollText aria-hidden="true" /> Read online
          </a>
        )}
        <a href={withBase(`/api/v1/files/${encodeURIComponent(file.id)}?download=true`)} download={file.filename} className={buttonVariants({ variant: "outline", size: "sm" })}>
          <Download aria-hidden="true" /> Download
        </a>
        {owner && <DeleteFileButton file={file} />}
      </div>
    </li>
  )
}

function UploadIcon({ status }: { status: UploadItem["status"] }) {
  if (status === "done") return <Check className="size-4 shrink-0 text-success" aria-hidden="true" />
  if (status === "error") return <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden="true" />
  return <Upload className="size-4 shrink-0 text-brass-text" aria-hidden="true" />
}

function UploadBar({ name, pct }: { name: string; pct: number | null }) {
  return (
    <div className="mt-1.5 h-1 bg-sunken" role="progressbar" aria-label={`Uploading ${name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
      <div className={cn("h-full bg-brass transition-[width] duration-150", pct === null && "w-1/3 animate-pulse")} style={pct === null ? undefined : { width: `${pct}%` }} />
    </div>
  )
}

function UploadRow({ item, onCancel, onDismiss }: { item: UploadItem; onCancel: () => void; onDismiss: () => void }) {
  const pct = item.fraction === null ? null : Math.round(item.fraction * 100)
  const busy = item.status === "uploading"
  const amount = busy ? (pct === null ? "…" : `${pct}%`) : formatBytes(item.size)
  return (
    <li className="flex items-center gap-3 border border-border bg-card px-3 py-2.5 text-sm" role="status">
      <UploadIcon status={item.status} />
      <div className="min-w-0 flex-1">
        <p className="truncate">{item.name}</p>
        {busy && <UploadBar name={item.name} pct={pct} />}
        {item.status === "error" && <p className="text-xs text-destructive">{item.error}</p>}
      </div>
      <span className="numeric text-xs text-muted-foreground">{amount}</span>
      <Button type="button" variant="ghost" size="icon-sm" onClick={busy ? onCancel : onDismiss} aria-label={busy ? `Cancel upload of ${item.name}` : `Dismiss ${item.name}`}>
        <X aria-hidden="true" />
      </Button>
    </li>
  )
}

/** Owner only: drag files here or choose them. */
function Dropzone({ bookId, empty }: { bookId: string; empty: boolean }) {
  const { items, add, cancel, dismiss } = useFileUploads(bookId)
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    if (e.dataTransfer.files.length) void add([...e.dataTransfer.files])
  }
  return (
    <div className={cn(!empty && "mt-5")}>
      <div
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn("flex flex-col items-center gap-3 border border-dashed px-4 py-7 text-center transition-colors", over ? "border-brass bg-brass/10" : "border-rule-strong")}
      >
        <Upload className="size-6 text-brass-text" strokeWidth={1.5} aria-hidden="true" />
        <p className="text-sm text-muted-foreground">{empty ? "No digital copy yet. " : ""}Drop an EPUB, PDF, text or Markdown file here.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}>
          Choose files
        </Button>
        <input ref={input} type="file" multiple hidden aria-label="Choose digital copies to upload" onChange={(e) => (void add([...(e.target.files ?? [])]), (e.target.value = ""))} />
      </div>
      {items.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label="Uploads">
          {items.map((item) => (
            <UploadRow key={item.key} item={item} onCancel={() => cancel(item.key)} onDismiss={() => dismiss(item.key)} />
          ))}
        </ul>
      )}
    </div>
  )
}

export function FilesSection({ book }: { book: Book }) {
  const { authenticated } = useAuth()
  return (
    <>
      {book.files.length > 0 && (
        <ul className="divide-y divide-border border-y border-border" aria-label="Digital copies">
          {book.files.map((f) => (
            <FileRow key={f.id} book={book} file={f} owner={authenticated} />
          ))}
        </ul>
      )}
      {authenticated && <Dropzone bookId={book.id} empty={book.files.length === 0} />}
      {!authenticated && book.files.length === 0 && <p className="text-sm text-muted-foreground">No digital copies.</p>}
    </>
  )
}
