"use client"

import { FileArchive, FileSpreadsheet, FileUp, X } from "lucide-react"
import { useId, useRef, useState, type DragEvent } from "react"
import { Button } from "@/components/ui/button"
import { formatBytes } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { ImportKind } from "./file-check"

const COPY: Record<ImportKind, { accept: string; noun: string; hint: string }> = {
  codex: { accept: ".codex,.zip", noun: ".codex file", hint: "A .codex archive exported from Codex" },
  csv: { accept: ".csv,text/csv", noun: "CSV file", hint: "A Goodreads export or a generic .csv" },
}

interface DropzoneProps {
  kind: ImportKind
  file: File | null
  disabled?: boolean
  error: string | null
  onFile: (file: File) => void
  onClear: () => void
}

function FileChip({ file, kind, disabled, onClear }: { file: File; kind: ImportKind; disabled?: boolean; onClear: () => void }) {
  const Icon = kind === "csv" ? FileSpreadsheet : FileArchive
  return (
    <div className="flex items-center gap-3 border border-border bg-paper-raised p-3">
      <Icon className="size-8 shrink-0 text-brass-text" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{file.name}</p>
        <p className="text-xs text-muted-foreground">{formatBytes(file.size)}</p>
      </div>
      <Button type="button" variant="ghost" size="icon-sm" onClick={onClear} disabled={disabled} aria-label={`Remove ${file.name}`}>
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}

/** A drop target that is also a real button + file input, so it works by keyboard and screen reader. */
export function Dropzone({ kind, file, disabled, error, onFile, onClear }: DropzoneProps) {
  const copy = COPY[kind]
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const errorId = useId()

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    const dropped = event.dataTransfer.files[0]
    if (dropped && !disabled) onFile(dropped)
  }

  if (file) return <FileChip file={file} kind={kind} disabled={disabled} onClear={onClear} />
  return (
    <div className="grid grid-cols-1 gap-2">
      <div
        onDragOver={(e) => {
          e.preventDefault()
          if (!disabled) setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn("grid place-items-center gap-3 border-2 border-dashed p-8 text-center transition-colors", over ? "border-brass bg-accent" : "border-border bg-muted/40")}
      >
        <FileUp className="size-8 text-brass-text" aria-hidden="true" />
        <div>
          <p className="font-display text-lg">Drop a {copy.noun} here</p>
          <p className="text-sm text-muted-foreground">{copy.hint}</p>
        </div>
        <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={disabled} aria-describedby={error ? errorId : undefined}>
          Choose a {copy.noun}
        </Button>
        <input
          ref={input}
          type="file"
          accept={copy.accept}
          className="sr-only"
          tabIndex={-1}
          aria-label={`Choose a ${copy.noun} to import`}
          onChange={(e) => {
            const picked = e.target.files?.[0]
            if (picked) onFile(picked)
            e.target.value = ""
          }}
        />
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
