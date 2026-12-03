"use client"

import { motion } from "motion/react"
import { useEffect, useState, type CSSProperties } from "react"
import { BookCover } from "@/components/codex/BookCover"
import { RarityBadge } from "@/components/codex/RarityBadge"
import { RatingStars } from "@/components/codex/RatingStars"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { useBook } from "@/lib/api/hooks"
import type { BookSummary } from "@/lib/api/schemas"
import { humanize } from "@/lib/filters/codec"
import { useMotionPreset } from "@/lib/motion"
import { authorLine } from "../shared"
import { backdropColor, blurb } from "./hero"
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

function Details({ book }: { book: BookSummary }) {
  const about = useBlurb(book.id)
  return (
    <div className="min-w-0 flex-1">
      <p className="eyebrow">Featured</p>
      <h2 className="line-clamp-2 font-display text-xl leading-tight font-medium sm:text-3xl">{book.title}</h2>
      {book.authors.length > 0 && <p className="truncate text-sm text-muted-foreground sm:text-base">{authorLine(book)}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
        {book.rarity && <RarityBadge rarity={book.rarity} />}
        {book.rating !== null && <RatingStars value={book.rating} size={14} />}
        {book.page_count !== null && <span className="numeric text-muted-foreground">{book.page_count} pages</span>}
        {book.read_status && <span className="text-muted-foreground">{humanize(book.read_status)}</span>}
      </div>
      {about && <p data-testid="hero-blurb" className="mt-2 line-clamp-2 text-sm text-muted-foreground sm:line-clamp-3">{about}</p>}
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
        <Details book={book} />
      </motion.div>
    </section>
  )
}
