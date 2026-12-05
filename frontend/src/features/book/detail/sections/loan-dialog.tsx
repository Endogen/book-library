"use client"

import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { useAddLoan, useUpdateLoan } from "@/lib/api/records-hooks"
import type { Loan } from "@/lib/api/schemas"
import { localDateStamp } from "@/lib/time"
import { validDates } from "../../lib/records"
import { DateInput, DialogField, NoteInput, SaveError, orNull } from "./record-parts"

interface Draft {
  borrower: string
  lent: string
  due: string
  returned: string
  note: string
}

const BLANK: Draft = { borrower: "", lent: "", due: "", returned: "", note: "" }

/** A new loan starts today; an existing one shows what it has. */
const draftOf = (l: Loan | null): Draft =>
  l ? { borrower: l.borrower, lent: l.lent_on ?? "", due: l.due_on ?? "", returned: l.returned_on ?? "", note: l.note ?? "" } : { ...BLANK, lent: localDateStamp() }

function problemsOf(d: Draft, tried: boolean) {
  return {
    borrower: tried && !d.borrower.trim() ? "Who has the book?" : null,
    due: validDates(d.lent, d.due) ? null : "That is before the day it was lent.",
    returned: validDates(d.lent, d.returned) ? null : "That is before the day it was lent.",
  }
}

function LoanForm({ bookId, loan, onDone }: { bookId: string; loan: Loan | null; onDone: () => void }) {
  const add = useAddLoan(bookId)
  const update = useUpdateLoan(bookId)
  const save = loan ? update : add
  const [draft, setDraft] = useState(() => draftOf(loan))
  const [tried, setTried] = useState(false)
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const problems = problemsOf(draft, tried)
  const closed = loan !== null && loan.returned_on !== null

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setTried(true)
    if (!draft.borrower.trim() || problems.due || problems.returned) return
    const body = { borrower: draft.borrower.trim(), lent_on: orNull(draft.lent), due_on: orNull(draft.due), note: orNull(draft.note) }
    if (loan) update.mutate({ id: loan.id, patch: closed ? { ...body, returned_on: orNull(draft.returned) } : body }, { onSuccess: () => (onDone(), toast.success("Loan updated")) })
    else add.mutate(body, { onSuccess: () => (onDone(), toast.success(`Lent to ${body.borrower}`)) })
  }

  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      <DialogField label="Lent to" error={problems.borrower}>
        {(id, describedBy) => <Input id={id} value={draft.borrower} maxLength={200} autoComplete="off" placeholder="A name" aria-invalid={!!problems.borrower || undefined} aria-describedby={describedBy} onChange={(e) => set({ borrower: e.target.value })} />}
      </DialogField>
      <div className="grid gap-4 sm:grid-cols-2">
        <DateInput label="Lent on" value={draft.lent} onChange={(lent) => set({ lent })} />
        <DateInput label="Due back" value={draft.due} onChange={(due) => set({ due })} error={problems.due} hint="Optional." />
        {closed && <DateInput label="Returned" value={draft.returned} onChange={(returned) => set({ returned })} error={problems.returned} hint="Empty it if the book is still out." />}
      </div>
      <NoteInput value={draft.note} onChange={(note) => set({ note })} rows={2} />
      <SaveError error={save.error} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant={loan ? "default" : "brass"} disabled={save.isPending}>
          {save.isPending && <Spinner />} {loan ? "Save" : "Lend"}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Lend the book (or edit a loan): who, since when, until when. */
export function LoanDialog({ bookId, title, loan, open, onClose }: { bookId: string; title: string; loan: Loan | null; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{loan ? "Edit loan" : "Lend this book"}</DialogTitle>
          <DialogDescription>{`“${title}”`}</DialogDescription>
        </DialogHeader>
        {open && <LoanForm key={loan?.id ?? "new"} bookId={bookId} loan={loan} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
