"use client"

import { motion } from "motion/react"
import { BookCover } from "@/components/codex/BookCover"
import { RarityBadge } from "@/components/codex/RarityBadge"
import { RatingStars } from "@/components/codex/RatingStars"
import { Button } from "@/components/ui/button"
import type { BookSummary } from "@/lib/api/schemas"
import { humanize } from "@/lib/filters/codec"
import { useMotionPreset } from "@/lib/motion"
import { authorLine } from "../shared"
import { backdropColor } from "./hero"

interface LibraryHeroProps {
  book: BookSummary
  onOpen: (book: BookSummary) => void
}

/** A banner for the book you are pointing at: its cover over a blurred wash of its own spine colour. */
export function LibraryHero({ book, onOpen }: LibraryHeroProps) {
  const fade = useMotionPreset("fade")
  return (
    <section aria-label="Featured book" className="relative mb-6 min-h-[8.5rem] overflow-hidden border sm:min-h-[10.5rem] border-border bg-card shadow-paper">
      <motion.div key={book.id} variants={fade} initial="hidden" animate="show" className="relative">
          <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
            <div className="absolute -inset-10 opacity-60 blur-3xl saturate-150" style={{ backgroundColor: backdropColor(book.spine_color) }} />
            <div className="absolute inset-0 bg-gradient-to-r from-card/20 via-card/70 to-card" />
          </div>
          <div className="relative flex items-center gap-4 p-4 sm:gap-6 sm:p-5">
            <BookCover book={book} alt="" elevation="lifted" sizes="120px" className="w-20 shrink-0 sm:w-28" />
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
            <Button variant="outline" onClick={() => onOpen(book)} className="hidden shrink-0 sm:inline-flex">
              Open
            </Button>
          </div>
      </motion.div>
    </section>
  )
}
