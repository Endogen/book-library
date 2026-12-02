"use client"

import { RarityBadge } from "@/components/codex/RarityBadge"
import { RatingStars } from "@/components/codex/RatingStars"
import { CopyButton } from "@/components/codex/CopyButton"
import { useAuth, useRateBook } from "@/lib/api/hooks"
import type { Book } from "@/lib/api/schemas"
import { barsOf, ean13Modules } from "../../lib/barcode"
import { Ledger, LedgerRow } from "../section-frame"

const QUIET = 9 // quiet zone, in modules, on both sides of a barcode

/** A real, scannable EAN-13 symbol drawn as SVG, with the digits underneath. */
export function BarcodeSvg({ code }: { code: string }) {
  const modules = ean13Modules(code)
  if (!modules) return null
  const bars = barsOf(modules)
  const width = modules.length + QUIET * 2
  const digits = (from: number, to: number) => code.slice(from, to)
  return (
    <figure className="inline-block border border-border bg-[#fffdf6] px-3 pt-3 pb-1.5 shadow-paper print:shadow-none">
      <svg viewBox={`0 0 ${width} 62`} role="img" aria-label={`Barcode ${code}`} className="block h-20 w-auto max-w-full text-[#1b1612]">
        {bars.map((b) => (
          <rect key={b.x} x={b.x + QUIET} y={0} width={b.width} height={b.guard ? 56 : 50} fill="currentColor" />
        ))}
        <g fill="currentColor" fontFamily="var(--font-geist-mono), monospace" fontSize="7.4" textAnchor="middle">
          <text x={QUIET - 5} y="60">
            {code[0]}
          </text>
          <text x={QUIET + 24} y="60" letterSpacing="2.2">
            {digits(1, 7)}
          </text>
          <text x={QUIET + 71} y="60" letterSpacing="2.2">
            {digits(7, 13)}
          </text>
        </g>
      </svg>
    </figure>
  )
}

function Copyable({ value, label }: { value: string; label: string }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="numeric font-mono text-[0.9375rem] tracking-wide">{value}</span>
      <CopyButton text={value} label={label} size="xs" variant="ghost" />
    </span>
  )
}

function OwnerRating({ book }: { book: Book }) {
  const { authenticated } = useAuth()
  const rate = useRateBook(book.id)
  if (book.rating === null && !authenticated) return <span className="text-muted-foreground">Not rated</span>
  return <RatingStars value={book.rating} size={18} showNumber onChange={authenticated ? (rating) => rate.mutate(rating) : undefined} onClear={authenticated ? () => rate.mutate(null) : undefined} />
}

function dateText(value: string | null): string | null {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) || value.length <= 4 ? value : d.toLocaleDateString("en", { year: "numeric", month: "long", day: value.length > 7 ? "numeric" : undefined })
}

export function FactsSection({ book }: { book: Book }) {
  const published = dateText(book.published_date)
  return (
    <div className="grid gap-8 md:grid-cols-[1fr_auto] md:items-start">
      <Ledger>
        {book.barcode && (
          <LedgerRow label="ISBN / barcode">
            <Copyable value={book.barcode} label="barcode" />
          </LedgerRow>
        )}
        {book.isbn10 && (
          <LedgerRow label="ISBN-10">
            <Copyable value={book.isbn10} label="ISBN-10" />
          </LedgerRow>
        )}
        {book.page_count && (
          <LedgerRow label="Pages">
            <span className="numeric">{book.page_count}</span>
          </LedgerRow>
        )}
        {published && <LedgerRow label="Published">{published}</LedgerRow>}
        {book.rarity && (
          <LedgerRow label="Rarity">
            <RarityBadge rarity={book.rarity} />
          </LedgerRow>
        )}
        <LedgerRow label="Rating"><OwnerRating book={book} /></LedgerRow>
        {book.metadata_source && <LedgerRow label="Metadata from">{book.metadata_source}</LedgerRow>}
      </Ledger>
      {book.barcode && <BarcodeSvg code={book.barcode} />}
    </div>
  )
}
