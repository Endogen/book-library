"use client"

import { Handshake, Library, Pencil, Undo2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useRemoveLoan, useUpdateLoan } from "@/lib/api/records-hooks"
import type { Book, Loan } from "@/lib/api/schemas"
import { localDateStamp } from "@/lib/time"
import { cn } from "@/lib/utils"
import { dateRange, loanStatus, newestFirst, shortDate } from "../../lib/records"
import { LoanDialog } from "./loan-dialog"
import { QuietEmpty, RowActions } from "./record-parts"

function LoanDates({ loan, today }: { loan: Loan; today: string }) {
  const status = loanStatus(loan, today)
  return (
    <dl className="mt-2 grid gap-x-8 gap-y-1 text-sm sm:grid-flow-col sm:justify-start">
      {loan.lent_on && (
        <div className="flex gap-2">
          <dt className="text-muted-foreground">Lent</dt>
          <dd className="numeric">
            {shortDate(loan.lent_on)}
            {status.outFor && <span className="text-muted-foreground"> · {status.outFor} ago</span>}
          </dd>
        </div>
      )}
      {loan.due_on && (
        <div className="flex gap-2">
          <dt className="text-muted-foreground">Due</dt>
          <dd className={cn("numeric", status.overdue && "font-medium text-oxblood dark:text-destructive")}>
            {shortDate(loan.due_on)}
            <span className={status.overdue ? undefined : "text-muted-foreground"}> · {status.overdue ? `${status.overdueBy} overdue` : status.dueIn}</span>
          </dd>
        </div>
      )}
    </dl>
  )
}

function OpenLoan({ book, loan, onEdit }: { book: Book; loan: Loan; onEdit: () => void }) {
  const update = useUpdateLoan(book.id)
  const today = localDateStamp()
  const { overdue } = loanStatus(loan, today)
  const returned = () =>
    update.mutate(
      { id: loan.id, patch: { returned_on: today } },
      {
        onSuccess: () => toast.success(`Back from ${loan.borrower}`, { action: { label: "Undo", onClick: () => update.mutate({ id: loan.id, patch: { returned_on: null } }) } }),
        onError: () => toast.error("Could not save that"),
      },
    )
  return (
    <div className={cn("border border-border bg-card/70 p-4 sm:p-5", overdue ? "shadow-[inset_3px_0_0_var(--oxblood)]" : "shadow-[inset_3px_0_0_var(--brass)]")} data-open-loan="">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="eyebrow flex items-center gap-2">
          <Handshake className="size-3.5 text-brass-text" aria-hidden="true" /> On loan
        </p>
        {overdue && <Badge variant="oxblood">Overdue</Badge>}
      </div>
      <p className="mt-2 font-display text-2xl leading-tight font-medium">{loan.borrower}</p>
      <LoanDates loan={loan} today={today} />
      {loan.note && <p className="mt-2 font-display leading-snug whitespace-pre-line text-muted-foreground italic">{loan.note}</p>}
      <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-4 print:hidden">
        <Button type="button" variant="brass" disabled={update.isPending} onClick={returned} className="touch:h-11">
          <Undo2 aria-hidden="true" /> Returned
        </Button>
        <Button type="button" variant="ghost" onClick={onEdit} className="touch:h-11">
          <Pencil aria-hidden="true" /> Edit
        </Button>
      </div>
    </div>
  )
}

function PastLoan({ book, loan, onEdit }: { book: Book; loan: Loan; onEdit: () => void }) {
  const remove = useRemoveLoan(book.id)
  const when = dateRange(loan.lent_on, loan.returned_on) ?? "Dates not noted"
  const out = loanStatus(loan, localDateStamp()).outFor
  return (
    <li className="flex items-start gap-3 py-3">
      <div className="min-w-0 flex-1 text-sm">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-medium">{loan.borrower}</span>
          <span className="numeric text-muted-foreground">{when}</span>
          {out && loan.lent_on && <span className="text-xs text-muted-foreground">· {out}</span>}
        </p>
        {loan.note && <p className="mt-1 font-display leading-snug whitespace-pre-line text-muted-foreground italic">{loan.note}</p>}
      </div>
      <RowActions label={`loan to ${loan.borrower}`} onEdit={onEdit} confirmTitle={`Forget the loan to ${loan.borrower}?`} confirmText="It leaves the book’s lending history." onDelete={() => remove.mutateAsync(loan.id)} />
    </li>
  )
}

type Editing = { loan: Loan | null } | null

/** Owner only: who has the book now, since when and until when, and who had it before. */
export function LendingSection({ book }: { book: Book }) {
  const [editing, setEditing] = useState<Editing>(null)
  const open = book.loans.find((l) => l.returned_on === null) ?? null
  const past = newestFirst(book.loans.filter((l) => l.returned_on !== null))
  const lend = (
    <Button type="button" variant="outline" size="sm" onClick={() => setEditing({ loan: null })}>
      <Handshake aria-hidden="true" /> Lend it
    </Button>
  )
  return (
    <>
      {open ? (
        <OpenLoan book={book} loan={open} onEdit={() => setEditing({ loan: open })} />
      ) : (
        <QuietEmpty icon={<Library className="size-4" aria-hidden="true" />} actions={lend}>
          {past.length ? "On your shelf." : "On your shelf. Lending it out? Note who has it and when it is due back."}
        </QuietEmpty>
      )}
      {past.length > 0 && (
        <div className="mt-6">
          <p className="eyebrow mb-1">Lent before</p>
          <ul className="divide-y divide-border border-y border-border" aria-label="Past loans">
            {past.map((l) => (
              <PastLoan key={l.id} book={book} loan={l} onEdit={() => setEditing({ loan: l })} />
            ))}
          </ul>
        </div>
      )}
      <LoanDialog bookId={book.id} title={book.title} loan={editing?.loan ?? null} open={editing !== null} onClose={() => setEditing(null)} />
    </>
  )
}
