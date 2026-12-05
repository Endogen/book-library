"use client"

import { BookOpen, BookX, Check, Plus, RotateCcw } from "lucide-react"
import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useAuth } from "@/lib/api/hooks"
import { useAddReading, useRemoveReading, useSetCurrentPage, useUpdateReading } from "@/lib/api/records-hooks"
import type { Book, Reading, ReadingOutcome } from "@/lib/api/schemas"
import { localDateStamp } from "@/lib/time"
import { cn } from "@/lib/utils"
import { dateRange, newestFirst, progressOf, readCountLabel, readingDays, shortDate, spanLabel } from "../../lib/records"
import { ReadingDialog } from "./reading-dialog"
import { QuietEmpty, RowActions } from "./record-parts"

const OUTCOME: Record<ReadingOutcome, { label: string; icon: typeof Check; tone: string }> = {
  read: { label: "Read", icon: Check, tone: "text-forest dark:text-success" },
  reading: { label: "Reading", icon: BookOpen, tone: "text-brass-text" },
  abandoned: { label: "Abandoned", icon: BookX, tone: "text-muted-foreground" },
}

/** The bookmark as a bar: brass on a sunken rule, with the page and the share of the book. */
export function ProgressBar({ page, total, percent }: { page: number; total: number | null; percent: number | null }) {
  return (
    <div>
      <p className="flex items-baseline justify-between gap-4">
        <span className="numeric font-display text-2xl leading-none font-medium">
          Page {page}
          {total !== null && <span className="text-base font-normal text-muted-foreground"> of {total}</span>}
        </span>
        {percent !== null && <span className="numeric text-sm font-semibold text-brass-text">{percent}%</span>}
      </p>
      {percent !== null && (
        <div className="mt-3 h-1.5 bg-sunken shadow-[inset_0_0_0_1px_var(--border)]" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`Page ${page} of ${total}, ${percent}%`}>
          <div className="h-full bg-brass transition-[width] duration-500 ease-out" style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  )
}

const pageText = (page: number | null) => (page === null ? "" : String(page))

/** The typed page as the API takes it: null for blank, NaN for anything the server would refuse. */
function parsePage(text: string): number | null {
  if (text.trim() === "") return null
  const n = Number(text)
  return Number.isInteger(n) && n >= 0 && n <= 100000 ? n : Number.NaN
}

/** Owner: the page they are on, saved with Enter or the button. */
function PageForm({ book }: { book: Book }) {
  const setPage = useSetCurrentPage(book.id)
  const [text, setText] = useState(pageText(book.current_page))
  const [seen, setSeen] = useState(book.current_page)
  if (seen !== book.current_page) {
    setSeen(book.current_page)
    setText(pageText(book.current_page))
  }
  const value = parsePage(text)
  const valid = !Number.isNaN(value)
  const changed = value !== book.current_page
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!valid || !changed) return
    setPage.mutate(value, { onError: () => toast.error("Could not save the page") })
  }
  return (
    <form onSubmit={submit} className="flex items-end gap-2">
      <label className="grid gap-1.5">
        <span className="eyebrow">I am on page</span>
        <Input type="number" inputMode="numeric" min={0} max={100000} value={text} onChange={(e) => setText(e.target.value)} aria-invalid={!valid || undefined} className="numeric h-9 w-24 touch:h-11" />
      </label>
      <Button type="submit" variant="outline" disabled={!valid || !changed || setPage.isPending} className="touch:h-11">
        Update
      </Button>
    </form>
  )
}

/** Finished / Abandon on the open read, each with an undo. */
function CloseButtons({ book, reading }: { book: Book; reading: Reading }) {
  const update = useUpdateReading(book.id)
  const close = (outcome: "read" | "abandoned") =>
    update.mutate(
      { id: reading.id, patch: { outcome, finished_on: localDateStamp() } },
      {
        onSuccess: () =>
          toast.success(outcome === "read" ? `Finished “${book.title}”` : "Set aside", {
            description: outcome === "read" ? "Now is a good moment for a rating or a review." : "Edit the read to note where you stopped.",
            action: { label: "Undo", onClick: () => update.mutate({ id: reading.id, patch: { outcome: "reading", finished_on: null } }) },
          }),
        onError: () => toast.error("Could not save that"),
      },
    )
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="brass" disabled={update.isPending} onClick={() => close("read")} className="touch:h-11">
        <Check aria-hidden="true" /> Finished
      </Button>
      <Button type="button" variant="ghost" disabled={update.isPending} onClick={() => close("abandoned")} className="touch:h-11">
        Abandon
      </Button>
    </div>
  )
}

function NowReading({ book, reading, owner }: { book: Book; reading: Reading; owner: boolean }) {
  const progress = progressOf(book.current_page, book.page_count)
  const since = reading.started_on ? `since ${shortDate(reading.started_on)}` : null
  return (
    <div className="border border-border bg-card/70 p-4 shadow-[inset_3px_0_0_var(--brass)] sm:p-5" data-now-reading="">
      <p className="eyebrow flex flex-wrap items-center gap-x-2">
        <BookOpen className="size-3.5 text-brass-text" aria-hidden="true" />
        Reading now{since && <span className="font-normal tracking-normal normal-case">· {since}</span>}
      </p>
      {reading.note && <p className="mt-2 font-display leading-snug whitespace-pre-line text-muted-foreground italic">{reading.note}</p>}
      <div className="mt-3">
        {progress ? <ProgressBar {...progress} /> : <p className="text-sm text-muted-foreground">{owner ? "Note the page you are on to see how far along you are." : "No page noted yet."}</p>}
        {progress && progress.total === null && owner && <p className="mt-2 text-xs text-muted-foreground">Add the page count to the book to see a progress bar.</p>}
      </div>
      {owner && (
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-border pt-4 print:hidden">
          <PageForm book={book} />
          <CloseButtons book={book} reading={reading} />
        </div>
      )}
    </div>
  )
}

/** Not reading it right now: start (or start again), or log a read from before. */
function StartActions({ book, onLogPast }: { book: Book; onLogPast: () => void }) {
  const add = useAddReading(book.id)
  const again = book.readings.length > 0
  const start = () => add.mutate({ outcome: "reading", started_on: localDateStamp() }, { onSuccess: () => toast.success(again ? "Reading it again" : "Happy reading"), onError: () => toast.error("Could not start the read") })
  return (
    <>
      <Button type="button" variant={again ? "outline" : "default"} size="sm" disabled={add.isPending} onClick={start}>
        {again ? <RotateCcw aria-hidden="true" /> : <BookOpen aria-hidden="true" />} {again ? "Read again" : "Start reading"}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onLogPast}>
        <Plus aria-hidden="true" /> Log a past read
      </Button>
    </>
  )
}

function ReadingRow({ book, reading, owner, onEdit }: { book: Book; reading: Reading; owner: boolean; onEdit: () => void }) {
  const remove = useRemoveReading(book.id)
  const { label, icon: Icon, tone } = OUTCOME[reading.outcome]
  const days = readingDays(reading)
  const when = dateRange(reading.started_on, reading.finished_on) ?? "Dates not noted"
  const name = `read ${reading.started_on || reading.finished_on ? when.toLowerCase() : "without dates"}`
  return (
    <li className="flex items-start gap-3 py-3" data-reading={reading.outcome}>
      <span className={cn("mt-0.5 grid size-7 shrink-0 place-items-center border border-border bg-sunken", tone)} title={label}>
        <Icon className="size-3.5" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-medium">{label}</span>
          <span className="numeric text-muted-foreground">{when}</span>
          {days !== null && <span className="text-xs text-muted-foreground">· {spanLabel(days)}</span>}
        </p>
        {reading.note && <p className="mt-1 font-display text-[0.95rem] leading-snug whitespace-pre-line text-muted-foreground italic">{reading.note}</p>}
      </div>
      {owner && <RowActions label={name} onEdit={onEdit} confirmTitle="Delete this read?" confirmText="It leaves the reading log. The book’s status follows the latest read that is left." onDelete={() => remove.mutateAsync(reading.id)} />}
    </li>
  )
}

function ReadingLog({ book, owner, onEdit }: { book: Book; owner: boolean; onEdit: (r: Reading) => void }) {
  const rows = newestFirst(book.readings.filter((r) => r.outcome !== "reading"))
  if (rows.length === 0) return null
  const count = readCountLabel(book.readings)
  return (
    <div className="mt-6 first:mt-0">
      <p className="eyebrow mb-1 flex items-center justify-between gap-3">
        <span>Reading log</span>
        {count && <span className="font-normal tracking-normal normal-case text-brass-text">{count}</span>}
      </p>
      <ul className="divide-y divide-border border-y border-border" aria-label="Reading log">
        {rows.map((r) => (
          <ReadingRow key={r.id} book={book} reading={r} owner={owner} onEdit={() => onEdit(r)} />
        ))}
      </ul>
    </div>
  )
}

type Editing = { reading: Reading | null } | null

function OpenReadLinks({ onLogPast, onEdit }: { onLogPast: () => void; onEdit: () => void }) {
  return (
    <p className="mt-2 flex flex-wrap justify-end gap-x-5 print:hidden">
      <Button type="button" variant="link" size="xs" className="px-0" onClick={onLogPast}>
        Log a past read
      </Button>
      <Button type="button" variant="link" size="xs" className="px-0" onClick={onEdit}>
        Edit the current read
      </Button>
    </p>
  )
}

function OwnerStart({ book, open, onLogPast }: { book: Book; open: Reading | null; onLogPast: () => void }) {
  if (open) return null
  if (book.readings.length === 0)
    return (
      <QuietEmpty icon={<BookOpen className="size-4" aria-hidden="true" />} actions={<StartActions book={book} onLogPast={onLogPast} />}>
        No reads logged yet. Start one now, or note when you read it before.
      </QuietEmpty>
    )
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <StartActions book={book} onLogPast={onLogPast} />
    </div>
  )
}

/** The owner's way in: links under the open read, or the start buttons; and the dialog both open. */
function OwnerControls({ book, open, editing, setEditing }: { book: Book; open: Reading | null; editing: Editing; setEditing: (next: Editing) => void }) {
  const logPast = () => setEditing({ reading: null })
  const target = editing?.reading ?? null
  return (
    <>
      {open ? <OpenReadLinks onLogPast={logPast} onEdit={() => setEditing({ reading: open })} /> : <OwnerStart book={book} open={open} onLogPast={logPast} />}
      <ReadingDialog bookId={book.id} reading={target} open={editing !== null} canOpen={!open || target?.id === open.id} onClose={() => setEditing(null)} />
    </>
  )
}

export function ReadingSection({ book }: { book: Book }) {
  const { authenticated: owner } = useAuth()
  const [editing, setEditing] = useState<Editing>(null)
  const open = book.readings.find((r) => r.outcome === "reading") ?? null
  return (
    <>
      {open && <NowReading book={book} reading={open} owner={owner} />}
      {owner && <OwnerControls book={book} open={open} editing={editing} setEditing={setEditing} />}
      <ReadingLog book={book} owner={owner} onEdit={(reading) => setEditing({ reading })} />
    </>
  )
}
