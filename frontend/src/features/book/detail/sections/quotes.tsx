"use client"

import { Plus, Quote as QuoteGlyph } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/lib/api/hooks"
import { useRemoveQuote } from "@/lib/api/records-hooks"
import type { Book, Quote } from "@/lib/api/schemas"
import { QuoteDialog } from "./quote-dialog"
import { QuietEmpty, RowActions } from "./record-parts"

/** "p. 42", "pp. 42–43", or the page as written ("xii", "Prologue"). */
export function pageLabel(page: string | null): string | null {
  if (!page) return null
  if (/^\d+\s*[-–]\s*\d+$/.test(page)) return `pp. ${page.replace(/\s*[-–]\s*/, "–")}`
  return /^\d+$/.test(page) || /^[ivxlcdm]+$/i.test(page) ? `p. ${page}` : page
}

function QuoteItem({ book, quote, owner, onEdit }: { book: Book; quote: Quote; owner: boolean; onEdit: () => void }) {
  const remove = useRemoveQuote(book.id)
  const page = pageLabel(quote.page)
  return (
    <li className="flex flex-col gap-1 py-5 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:gap-3" data-quote="">
      <figure className="min-w-0 flex-1 border-l-2 border-brass/70 pl-4 sm:pl-5">
        <blockquote className="font-display text-lg leading-relaxed whitespace-pre-line text-pretty italic sm:text-xl">{quote.text}</blockquote>
        {(page || quote.note) && (
          <figcaption className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
            {page && <span className="numeric small-caps tracking-wider text-brass-text">{page}</span>}
            {quote.note && <span className="text-muted-foreground">{quote.note}</span>}
          </figcaption>
        )}
      </figure>
      {owner && <RowActions className="-mb-2 self-end sm:mb-0 sm:-mt-1 sm:self-start" label={`quote${page ? ` from ${page}` : ""}: ${quote.text.slice(0, 40)}`} onEdit={onEdit} confirmTitle="Delete this quote?" confirmText="The passage leaves the book’s quotes." onDelete={() => remove.mutateAsync(quote.id)} />}
    </li>
  )
}

type Editing = { quote: Quote | null } | null

export function QuotesSection({ book }: { book: Book }) {
  const { authenticated: owner } = useAuth()
  const [editing, setEditing] = useState<Editing>(null)
  const add = (
    <Button type="button" variant="outline" size="sm" onClick={() => setEditing({ quote: null })}>
      <Plus aria-hidden="true" /> Add a quote
    </Button>
  )
  return (
    <>
      {book.quotes.length > 0 ? (
        <ul className="divide-y divide-border" aria-label="Quotes">
          {book.quotes.map((q) => (
            <QuoteItem key={q.id} book={book} quote={q} owner={owner} onEdit={() => setEditing({ quote: q })} />
          ))}
        </ul>
      ) : (
        owner && (
          <QuietEmpty icon={<QuoteGlyph className="size-4" aria-hidden="true" />} actions={add}>
            Keep the lines worth remembering, with the page they are on.
          </QuietEmpty>
        )
      )}
      {owner && book.quotes.length > 0 && <div className="mt-5 print:hidden">{add}</div>}
      {owner && <QuoteDialog bookId={book.id} quote={editing?.quote ?? null} open={editing !== null} onClose={() => setEditing(null)} />}
    </>
  )
}
