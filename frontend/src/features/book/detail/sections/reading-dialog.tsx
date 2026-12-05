"use client"

import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { ChoiceGroup, type Choice } from "@/components/codex/FormBlocks"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { useAddReading, useUpdateReading } from "@/lib/api/records-hooks"
import type { Reading, ReadingOutcome } from "@/lib/api/schemas"
import { validDates } from "../../lib/records"
import { DateInput, NoteInput, SaveError, orNull } from "./record-parts"

interface Draft {
  outcome: ReadingOutcome
  started: string
  finished: string
  note: string
}

const draftOf = (r: Reading | null): Draft => ({ outcome: r?.outcome ?? "read", started: r?.started_on ?? "", finished: r?.finished_on ?? "", note: r?.note ?? "" })

const CHOICES: Choice<ReadingOutcome>[] = [
  { value: "read", label: "Finished it" },
  { value: "abandoned", label: "Stopped" },
  { value: "reading", label: "Still reading" },
]

/** Only one read can be open: "Still reading" is offered when no other read is. */
const choicesFor = (canOpen: boolean) => (canOpen ? CHOICES : CHOICES.filter((c) => c.value !== "reading"))

function ReadingForm({ bookId, reading, canOpen, onDone }: { bookId: string; reading: Reading | null; canOpen: boolean; onDone: () => void }) {
  const add = useAddReading(bookId)
  const update = useUpdateReading(bookId)
  const save = reading ? update : add
  const [draft, setDraft] = useState(() => draftOf(reading))
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const open = draft.outcome === "reading"
  const datesOk = open || validDates(draft.started, draft.finished)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!datesOk) return
    const body = { outcome: draft.outcome, started_on: orNull(draft.started), finished_on: open ? null : orNull(draft.finished), note: orNull(draft.note) }
    const done = () => (onDone(), toast.success(reading ? "Read updated" : "Read logged"))
    if (reading) update.mutate({ id: reading.id, patch: body }, { onSuccess: done })
    else add.mutate(body, { onSuccess: done })
  }

  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      <ChoiceGroup name="outcome" label="How it went" value={draft.outcome} options={choicesFor(canOpen)} onChange={(outcome) => set({ outcome })} className={canOpen ? undefined : "sm:grid-cols-2"} />
      <div className="grid gap-4 sm:grid-cols-2">
        <DateInput label="Started" value={draft.started} onChange={(started) => set({ started })} />
        {!open && <DateInput label={draft.outcome === "abandoned" ? "Stopped on" : "Finished"} value={draft.finished} onChange={(finished) => set({ finished })} error={datesOk ? null : "That is before the day it started."} />}
      </div>
      <NoteInput value={draft.note} onChange={(note) => set({ note })} hint="Where you stopped, who gave it to you, what it was like this time. Only you see notes." />
      <SaveError error={save.error} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending || !datesOk}>
          {save.isPending && <Spinner />} {reading ? "Save" : "Log read"}
        </Button>
      </DialogFooter>
    </form>
  )
}

interface ReadingDialogProps {
  bookId: string
  /** The read being edited; null logs a new one. */
  reading: Reading | null
  open: boolean
  /** Whether this read may be (or stay) the open one. */
  canOpen: boolean
  onClose: () => void
}

/** Log a past read (or edit one): how it went, when, and a private note. */
export function ReadingDialog({ bookId, reading, open, canOpen, onClose }: ReadingDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{reading ? "Edit this read" : "Log a read"}</DialogTitle>
          <DialogDescription>{reading ? "Dates you do not know can stay empty." : "A read from before, or one you have just finished. Dates you do not know can stay empty."}</DialogDescription>
        </DialogHeader>
        {open && <ReadingForm key={reading?.id ?? "new"} bookId={bookId} reading={reading} canOpen={canOpen} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
