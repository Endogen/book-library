"use client"

import { ArrowRight, CircleAlert, Loader2, PenLine, RefreshCw, ScanText } from "lucide-react"
import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { hasPart, togglePart, type CoverGuess, type CoverLine } from "./guess"
import type { OcrProgress } from "./ocr"
import type { OcrState } from "./use-ocr"

interface ReadStepProps {
  photoUrl: string
  ocr: OcrState
  /** Wins over the engine's guess (the owner came back from a later step). */
  initial: { title: string; author: string }
  onCancel: () => void
  onRetry: () => void
  onFind: (fields: { title: string; author: string }) => void
  onManual: (fields: { title: string; author: string }) => void
}

export function progressLabel({ phase, fraction }: OcrProgress): string {
  const pct = fraction === null ? "" : ` ${Math.round(fraction * 100)}%`
  return phase === "loading" ? `Preparing the reader${pct} (first time only)` : `Reading the cover${pct}`
}

function Photo({ url }: { url: string }) {
  return (
    <div className="chamfer chamfer-tr bg-sunken p-3 [--chamfer:16px]">
      {/* eslint-disable-next-line @next/next/no-img-element -- local object URL of the picture just taken */}
      <img src={url} alt="The cover photo you took" className="mx-auto max-h-[22rem] w-auto max-w-full object-contain shadow-paper lg:max-h-[30rem]" data-testid="photo-preview" />
    </div>
  )
}

function Reading({ progress, onCancel }: { progress: OcrProgress; onCancel: () => void }) {
  const percent = progress.fraction === null ? null : Math.round(progress.fraction * 100)
  return (
    <div className="space-y-4 border border-border bg-card p-5" role="status" aria-live="polite" data-testid="ocr-running">
      <p className="flex items-center gap-2 font-display text-lg">
        <Loader2 className="size-5 animate-spin text-brass-text" aria-hidden="true" /> {progressLabel(progress)}
      </p>
      <div className="h-1.5 bg-border" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined} aria-label="Reading progress">
        <div className={cn("h-full bg-brass transition-[width] duration-300", percent === null && "w-1/3 animate-pulse")} style={percent === null ? undefined : { width: `${percent}%` }} />
      </div>
      <p className="text-sm text-muted-foreground">The text is recognised on this device. Nothing is uploaded.</p>
      <Button type="button" variant="outline" className="min-h-11" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  )
}

function Failed({ message, onRetry, onManual }: { message: string; onRetry: () => void; onManual: () => void }) {
  return (
    <div role="alert" className="space-y-4 border border-destructive/40 bg-destructive/5 p-5">
      <div className="flex gap-3">
        <CircleAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
        <div>
          <p className="font-display text-lg">The cover could not be read</p>
          <p className="mt-1 text-sm text-muted-foreground">{message}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={onRetry}>
          <RefreshCw aria-hidden="true" /> Try again
        </Button>
        <Button type="button" variant="outline" onClick={onManual}>
          <PenLine aria-hidden="true" /> Type the title instead
        </Button>
      </div>
    </div>
  )
}

function LineChips({ lines, title, author, onToggle }: { lines: CoverLine[]; title: string; author: string; onToggle: (field: "title" | "author", line: CoverLine) => void }) {
  if (lines.length === 0) return <p className="text-sm text-muted-foreground">No text could be made out. Type the title and author below.</p>
  return (
    <ul className="space-y-1.5" aria-label="Text found on the cover">
      {lines.map((line) => (
        <li key={line.id} className="flex items-stretch gap-1.5 border border-border bg-card" data-testid="ocr-line">
          <span className="min-w-0 flex-1 self-center truncate px-3 py-2 text-sm">{line.text}</span>
          {(["title", "author"] as const).map((field) => {
            const on = hasPart(field === "title" ? title : author, line.text)
            return (
              <button
                key={field}
                type="button"
                aria-pressed={on}
                aria-label={`${on ? "Remove from" : "Use as"} ${field}: ${line.text}`}
                onClick={() => onToggle(field, line)}
                className={cn("min-h-11 min-w-16 border-l border-border px-2 text-xs font-medium capitalize outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "bg-brass/25 text-foreground" : "text-muted-foreground hover:bg-accent")}
              >
                {field}
              </button>
            )
          })}
        </li>
      ))}
    </ul>
  )
}

function Fields({ guess, initial, onFind, onManual }: { guess: CoverGuess | null; initial: ReadStepProps["initial"]; onFind: ReadStepProps["onFind"]; onManual: ReadStepProps["onManual"] }) {
  const ids = { title: useId(), author: useId() }
  const [title, setTitle] = useState(initial.title || guess?.title || "")
  const [author, setAuthor] = useState(initial.author || guess?.author || "")
  const toggle = (field: "title" | "author", line: CoverLine) => (field === "title" ? setTitle((v) => togglePart(v, line.text)) : setAuthor((v) => togglePart(v, line.text)))
  const ready = title.trim().length > 0
  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault()
        if (ready) onFind({ title: title.trim(), author: author.trim() })
      }}
    >
      <p className="eyebrow flex items-center gap-1.5">
        <ScanText className="size-4" aria-hidden="true" /> What we read. Check it, fix it.
      </p>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor={ids.title} className="text-sm font-medium">
            Title
          </label>
          <Input id={ids.title} value={title} onChange={(e) => setTitle(e.target.value)} className="min-h-11 text-base" autoComplete="off" data-testid="read-title" />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={ids.author} className="text-sm font-medium">
            Author
          </label>
          <Input id={ids.author} value={author} onChange={(e) => setAuthor(e.target.value)} className="min-h-11 text-base" autoComplete="off" data-testid="read-author" />
        </div>
      </div>
      {guess && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">Tap a line to use it as the title or author. Tap again to take it out.</p>
          <LineChips lines={guess.lines} title={title} author={author} onToggle={toggle} />
        </div>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" size="lg" variant="brass" className="min-h-12" disabled={!ready}>
          Find this book <ArrowRight aria-hidden="true" />
        </Button>
        <Button type="button" size="lg" variant="outline" className="min-h-12" onClick={() => onManual({ title: title.trim(), author: author.trim() })}>
          <PenLine aria-hidden="true" /> Skip, enter by hand
        </Button>
      </div>
    </form>
  )
}

/** Step two: the photo beside what the engine read, with fields to correct and lines to tap into place. */
export function ReadStep({ photoUrl, ocr, initial, onCancel, onRetry, onFind, onManual }: ReadStepProps) {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <Photo url={photoUrl} />
      <div className="min-w-0">
        {ocr.status === "running" && <Reading progress={ocr.progress} onCancel={onCancel} />}
        {ocr.status === "error" && <Failed message={ocr.message} onRetry={onRetry} onManual={() => onManual({ title: initial.title, author: initial.author })} />}
        {ocr.status === "done" && <Fields key="done" guess={ocr.guess} initial={initial} onFind={onFind} onManual={onManual} />}
        {ocr.status === "idle" && <Fields key="idle" guess={null} initial={initial} onFind={onFind} onManual={onManual} />}
      </div>
    </div>
  )
}
