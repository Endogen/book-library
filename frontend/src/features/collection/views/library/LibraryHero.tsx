"use client"

import { motion } from "motion/react"
import { useEffect, useRef, useState, type CSSProperties } from "react"
import { BookCover } from "@/components/codex/BookCover"
import { RarityBadge } from "@/components/codex/RarityBadge"
import { RatingStars } from "@/components/codex/RatingStars"
import { Button } from "@/components/ui/button"
import type { BookSummary } from "@/lib/api/schemas"
import { humanize } from "@/lib/filters/codec"
import { useMotionPreset } from "@/lib/motion"
import { authorLine } from "../shared"
import { backdropColor } from "./hero"
import "./hero.css"

interface LibraryHeroProps {
  book: BookSummary
  onOpen: (book: BookSummary) => void
}

/**
 * True once the banner's natural position has scrolled up under the sticky top bar, i.e. while it is pinned.
 * An IntersectionObserver on a zero-height sentinel just above the banner: no scroll listener, no layout reads per frame.
 * `headerHeight` (px) is the measured height of the sticky top bar.
 */
function usePinned(headerHeight: number) {
  const sentinel = useRef<HTMLDivElement>(null)
  const [pinned, setPinned] = useState(false)
  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const observer = new IntersectionObserver(
      ([entry]) => setPinned(!entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0) + headerHeight + 1),
      { rootMargin: `-${Math.round(headerHeight) + 1}px 0px 0px 0px`, threshold: 0 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [headerHeight])
  return { sentinel, pinned }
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

function Details({ book }: { book: BookSummary }) {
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
    </div>
  )
}

/**
 * A banner for the book you are pointing at: its cover over a blurred wash of its own spine colour.
 * It pins under the top bar while the wall scrolls beneath it. Pinned, it folds to a one-row bar (small cover, title,
 * author, Open); the height it gives up becomes bottom margin, so the posters below never jump.
 */
export function LibraryHero({ book, onOpen }: LibraryHeroProps) {
  const fade = useMotionPreset("fade")
  const headerHeight = useHeaderHeight()
  const { sentinel, pinned } = usePinned(headerHeight)
  return (
    <>
      <div ref={sentinel} aria-hidden="true" className="h-0" />
      <section
        aria-label="Featured book"
        data-compact={pinned}
        className="cx-hero border border-border bg-card shadow-paper"
        style={{ "--cx-header": `${headerHeight}px` } as CSSProperties}
      >
        <motion.div key={book.id} variants={fade} initial="hidden" animate="show" className="absolute inset-0 overflow-hidden">
          <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
            <div className="absolute -inset-10 opacity-60 blur-3xl saturate-150" style={{ backgroundColor: backdropColor(book.spine_color) }} />
            <div className="absolute inset-0 bg-gradient-to-r from-card/20 via-card/70 to-card" />
          </div>
        </motion.div>
        <div className="cx-hero-full" inert={pinned}>
          <motion.div key={`${book.id}-full`} variants={fade} initial="hidden" animate="show" className="flex h-full items-center gap-4 p-4 sm:gap-6 sm:p-5">
            <BookCover book={book} alt="" elevation="lifted" sizes="120px" className="w-20 shrink-0 sm:w-28" />
            <Details book={book} />
            <Button variant="outline" onClick={() => onOpen(book)} className="hidden shrink-0 sm:inline-flex">
              Open
            </Button>
          </motion.div>
        </div>
        <div className="cx-hero-compact absolute inset-x-0 top-0 flex items-center gap-3 px-3" inert={!pinned} aria-hidden={!pinned}>
          <BookCover book={book} alt="" elevation="paper" sizes="48px" className="w-10 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-base leading-tight font-medium">{book.title}</p>
            {book.authors.length > 0 && <p className="truncate text-xs text-muted-foreground">{authorLine(book)}</p>}
          </div>
          <Button variant="outline" size="sm" onClick={() => onOpen(book)} className="shrink-0">
            Open
          </Button>
        </div>
      </section>
    </>
  )
}
