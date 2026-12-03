"use client"

import { motion } from "motion/react"
import { useEffect, useState, type CSSProperties } from "react"
import { BookCover } from "@/components/codex/BookCover"
import { RarityBadge } from "@/components/codex/RarityBadge"
import { RatingStars } from "@/components/codex/RatingStars"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { useLengthUnit } from "@/hooks/use-length-unit"
import { useBook, useSettings } from "@/lib/api/hooks"
import type { BookSummary } from "@/lib/api/schemas"
import { humanize } from "@/lib/filters/codec"
import { useMotionPreset } from "@/lib/motion"
import { authorLine } from "../shared"
import { backdropColor, blurb, heroFacts, type HeroFacts } from "./hero"
import "./hero.css"

interface LibraryHeroProps {
  book: BookSummary
}

/** Height (px) of the sticky top bar, kept current: the banner pins right under it without a magic number. */
function useHeaderHeight() {
  const [height, setHeight] = useState(57)
  useEffect(() => {
    const header = document.querySelector<HTMLElement>("header.sticky")
    if (!header) return
    const update = () => setHeight(Math.round(header.getBoundingClientRect().height))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(header)
    return () => observer.disconnect()
  }, [])
  return height
}

/** The book's one-sentence description. The list does not carry it, so it is fetched once the pointer rests on the book. */
function useBlurb(id: string) {
  const settled = useDebouncedValue(id, 150)
  const { data } = useBook(settled)
  return settled === id && data?.id === id ? blurb(data.summary) : null
}

function Chips({ facts }: { facts: HeroFacts }) {
  const chips = [...facts.flags, ...facts.categories]
  if (chips.length === 0) return null
  return (
    <ul aria-label="Flags and categories" className="mt-2 flex flex-wrap gap-1.5">
      {chips.map((chip, i) => (
        <li key={chip} className={`border px-2 py-0.5 text-xs ${i < facts.flags.length ? "border-brass/60 text-brass-text" : "border-border text-muted-foreground"}`}>
          {chip}
        </li>
      ))}
    </ul>
  )
}

/** The printed and personal details as a ledger: wide screens only, where the banner has the room. */
function Ledger({ facts }: { facts: HeroFacts }) {
  if (facts.ledger.length === 0) return null
  return (
    <dl data-testid="hero-ledger" className="hidden w-64 shrink-0 grid-cols-[auto_1fr] gap-x-4 gap-y-1 self-center border-l border-border pl-5 text-sm lg:grid xl:w-72">
      {facts.ledger.map((fact) => (
        <div key={fact.label} className="col-span-2 grid grid-cols-subgrid items-baseline">
          <dt className="eyebrow">{fact.label}</dt>
          <dd className="numeric truncate text-right">{fact.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Below lg there is no ledger, so the facts that matter most share one line (the series too, where there is no eyebrow). */
function MetaLine({ facts }: { facts: HeroFacts }) {
  const keep = facts.ledger.filter((f) => ["Publisher", "Published", "Binding"].includes(f.label)).map((f) => f.value)
  if (keep.length === 0 && !facts.series) return null
  return (
    <p data-testid="hero-meta" className="mt-1 truncate text-xs text-muted-foreground lg:hidden">
      {facts.series && <span className="sm:hidden">{facts.series} · </span>}
      {keep.join(" · ")}
    </p>
  )
}

function Details({ book, facts }: { book: BookSummary; facts: HeroFacts }) {
  const about = useBlurb(book.id)
  return (
    <div className="min-w-0 flex-1">
      <p className="eyebrow hidden truncate sm:block">{facts.series ?? "Featured"}</p>
      <h2 className="line-clamp-1 font-display text-xl leading-tight font-medium sm:text-3xl lg:line-clamp-2">{book.title}</h2>
      {book.authors.length > 0 && <p className="truncate text-sm text-muted-foreground sm:text-base">{authorLine(book)}</p>}
      <MetaLine facts={facts} />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
        {book.rarity && <RarityBadge rarity={book.rarity} />}
        {book.rating !== null && <RatingStars value={book.rating} size={14} />}
        {book.page_count !== null && <span className="numeric text-muted-foreground">{book.page_count} pages</span>}
        {book.read_status && <span className="text-muted-foreground">{humanize(book.read_status)}</span>}
      </div>
      <div className="hidden lg:block">
        <Chips facts={facts} />
      </div>
      {about && <p data-testid="hero-blurb" className="mt-2 line-clamp-1 text-sm text-muted-foreground lg:line-clamp-2">{about}</p>}
    </div>
  )
}

/**
 * A banner for the book you are pointing at: its cover and details over a blurred wash of its own spine colour.
 * It pins under the top bar while the wall scrolls beneath it, at the same size all the time. It only informs;
 * clicking a poster is what opens a book.
 */
export function LibraryHero({ book }: LibraryHeroProps) {
  const fade = useMotionPreset("fade")
  const headerHeight = useHeaderHeight()
  const [unit] = useLengthUnit()
  const locale = useSettings().data?.locale ?? "en"
  const facts = heroFacts(book, unit, locale)
  return (
    <section aria-label="Featured book" className="cx-hero border border-border bg-card shadow-paper" style={{ "--cx-header": `${headerHeight}px` } as CSSProperties}>
      <motion.div key={book.id} variants={fade} initial="hidden" animate="show" className="absolute inset-0 overflow-hidden">
        <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
          <div className="absolute -inset-10 opacity-60 blur-3xl saturate-150" style={{ backgroundColor: backdropColor(book.spine_color) }} />
          <div className="absolute inset-0 bg-gradient-to-r from-card/20 via-card/70 to-card" />
        </div>
      </motion.div>
      <motion.div key={`${book.id}-full`} variants={fade} initial="hidden" animate="show" className="absolute inset-0 flex items-center gap-4 p-4 sm:gap-6 sm:p-5">
        <BookCover book={book} alt="" elevation="lifted" sizes="120px" className="w-20 shrink-0 sm:w-28" />
        <Details book={book} facts={facts} />
        <Ledger facts={facts} />
      </motion.div>
    </section>
  )
}
