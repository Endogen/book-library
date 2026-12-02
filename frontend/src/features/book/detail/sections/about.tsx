"use client"

import Link from "next/link"
import { BookCover } from "@/components/codex/BookCover"
import type { Book, BookSummary } from "@/lib/api/schemas"
import { humanize } from "@/lib/filters/codec"
import { Ledger, LedgerRow } from "../section-frame"

function Summary({ text }: { text: string }) {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
  return (
    <div className="max-w-prose space-y-4 text-base leading-relaxed">
      {paragraphs.map((p, i) => (
        <p key={i} className={i === 0 && p.length > 180 ? "first-letter:float-left first-letter:mr-2 first-letter:font-display first-letter:text-6xl first-letter:leading-[0.8] first-letter:text-oxblood first-line:font-medium" : undefined}>
          {p}
        </p>
      ))}
    </div>
  )
}

function SeriesShelf({ book, siblings }: { book: Book; siblings: readonly BookSummary[] }) {
  if (!book.series_name) return null
  return (
    <div className="mt-8">
      <p className="eyebrow mb-3">
        Part of the series <span className="text-foreground normal-case">{book.series_name}</span>
        {book.series_index !== null && ` · No. ${book.series_index}`}
      </p>
      {siblings.length > 0 && (
        <ul className="flex gap-3 overflow-x-auto pb-2" aria-label={`Other books in ${book.series_name}`}>
          {siblings.map((s) => (
            <li key={s.id} className="w-20 shrink-0 sm:w-24">
              <Link href={`/books/${s.id}`} className="group block outline-none focus-visible:ring-2 focus-visible:ring-ring/70" title={s.title}>
                <BookCover book={s} alt={s.title} elevation="paper" sizes="96px" className="transition-transform duration-200 group-hover:-translate-y-1" />
                <span className="numeric mt-1 block text-center text-xs text-muted-foreground">{s.series_index !== null ? `No. ${s.series_index}` : " "}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function dimensionsText(book: Book): string | null {
  const d = book.dimensions
  if (!d) return null
  const parts = [d.height_mm, d.width_mm, d.thickness_mm].filter((v): v is number => v !== null)
  return parts.length ? `${parts.join(" × ")} mm` : null
}

export function AboutSection({ book, siblings }: { book: Book; siblings: readonly BookSummary[] }) {
  const rows: [string, string | null][] = [
    ["Publisher", book.publisher],
    ["Edition", book.edition],
    ["Language", book.language ? book.language.toUpperCase() : null],
    ["Binding", book.binding ? humanize(book.binding) : null],
    ["Dimensions", dimensionsText(book)],
  ]
  const present = rows.filter((r): r is [string, string] => r[1] !== null && r[1] !== "")
  return (
    <>
      {book.summary && <Summary text={book.summary} />}
      <SeriesShelf book={book} siblings={siblings} />
      {present.length > 0 && (
        <Ledger className={book.summary || book.series_name ? "mt-8" : undefined}>
          {present.map(([label, value]) => (
            <LedgerRow key={label} label={label}>
              {value}
            </LedgerRow>
          ))}
        </Ledger>
      )}
    </>
  )
}
