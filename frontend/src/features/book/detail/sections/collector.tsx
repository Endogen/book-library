"use client"

import { Plus } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { buttonVariants } from "@/components/ui/button"
import { useAuth } from "@/lib/api/hooks"
import type { Book } from "@/lib/api/schemas"
import { humanize } from "@/lib/filters/codec"
import { formatCurrency } from "@/lib/format"
import { Ledger, LedgerRow } from "../section-frame"

const day = (value: string | null): string | null => {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString("en", { year: "numeric", month: "long", day: "numeric" })
}

function acquisition(book: Book): string | null {
  const parts = [book.buy_price !== null ? formatCurrency(book.buy_price, book.buy_currency) : null, book.bought_at ? `at ${book.bought_at}` : null, day(book.buy_date) ? `on ${day(book.buy_date)}` : null]
  const text = parts.filter(Boolean).join(" ")
  return text || null
}

function Chips({ label, values }: { label: string; values: readonly string[] }) {
  if (values.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={label}>
      {values.map((v) => (
        <li key={v}>
          <Badge variant="secondary">{v}</Badge>
        </li>
      ))}
    </ul>
  )
}

function BlankNote({ show }: { show: boolean }) {
  return show ? <p className="text-sm text-muted-foreground">Nothing noted about this copy yet.</p> : null
}

function Notes({ notes, bookId }: { notes: string | null; bookId: string }) {
  const { authenticated } = useAuth()
  if (!notes) {
    return authenticated ? (
      <a href={`/books/${bookId}/edit`} className={buttonVariants({ variant: "outline", size: "sm", className: "mt-6 print:hidden" })}>
        <Plus aria-hidden="true" /> Add notes
      </a>
    ) : null
  }
  return (
    <blockquote className="mt-6 border-l-2 border-brass bg-sunken/50 px-5 py-4 font-display text-lg leading-relaxed whitespace-pre-line italic">
      {notes}
    </blockquote>
  )
}

export function CollectorSection({ book }: { book: Book }) {
  const rows: [string, React.ReactNode][] = [
    ["Condition", book.condition ? humanize(book.condition) : null],
    ["Signed", book.is_signed ? "Signed by the author" : null],
    ["Edition", book.is_first_edition ? "First edition" : null],
    ["Acquired", acquisition(book)],
    ["Shelf", book.location],
    ["Lent to", book.lent_to],
    ["Started", day(book.started_date)],
    ["Finished", day(book.read_date)],
  ]
  const present = rows.filter(([, v]) => v)
  const hasChips = book.tags.length > 0 || book.categories.length > 0
  return (
    <>
      {present.length > 0 && (
        <Ledger>
          {present.map(([label, value]) => (
            <LedgerRow key={label} label={label}>
              {value}
            </LedgerRow>
          ))}
        </Ledger>
      )}
      {hasChips && (
        <div className="mt-6 space-y-3">
          <Chips label="Categories" values={book.categories} />
          <Chips label="Tags" values={book.tags} />
        </div>
      )}
      <Notes notes={book.notes} bookId={book.id} />
      <BlankNote show={present.length === 0 && !book.notes && !hasChips} />
    </>
  )
}
