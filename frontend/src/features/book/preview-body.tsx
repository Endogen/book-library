"use client"

import { ChevronLeft, ChevronRight } from "lucide-react"
import { motion, useReducedMotion } from "motion/react"
import { useRef, type PointerEvent, type ReactNode } from "react"
import { RarityBadge } from "@/components/codex/RarityBadge"
import { RatingStars } from "@/components/codex/RatingStars"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useLengthUnit } from "@/hooks/use-length-unit"
import type { Book } from "@/lib/api/schemas"
import { formatDimensions } from "@/lib/dimensions"
import { humanize } from "@/lib/filters/codec"
import { BookActions } from "./book-actions"
import { ExpandableText } from "./expandable-text"
import { swipeIntent, type Neighbors, type SwipeIntent } from "./lib/swipe"
import { TiltCover } from "./tilt-cover"

const INTERACTIVE = "a,button,input,textarea,select,[role=slider],[role=tab]"

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="eyebrow mb-1">{label}</dt>
      <dd className="truncate text-sm">{children}</dd>
    </div>
  )
}

const yearOf = (date: string | null) => (date && /^\d{4}/.test(date) ? date.slice(0, 4) : date)

export function KeyFacts({ book }: { book: Book }) {
  const [unit] = useLengthUnit()
  const year = yearOf(book.published_date)
  const size = formatDimensions(book.dimensions, unit)
  const entries: [string, ReactNode][] = [
    ["Pages", book.page_count ? <span className="numeric">{book.page_count}</span> : null],
    ["Published", year ? <span className="numeric">{year}</span> : null],
    ["Publisher", book.publisher],
    ["Binding", book.binding ? humanize(book.binding) : null],
    ["Size", size === "—" ? null : <span className="numeric">{size}</span>],
    ["Language", book.language ? book.language.toUpperCase() : null],
    ["ISBN", book.barcode ? <span className="font-mono text-[0.8125rem]">{book.barcode}</span> : null],
  ]
  const present = entries.filter(([, v]) => v)
  if (present.length === 0) return null
  return (
    <dl className="grid grid-cols-2 gap-x-5 gap-y-3 border-y border-border py-3.5 sm:grid-cols-3">
      {present.map(([label, value]) => (
        <Fact key={label} label={label}>
          {value}
        </Fact>
      ))}
    </dl>
  )
}

function Stepper({ neighbors, onStep }: { neighbors: Neighbors; onStep: (to: "next" | "previous") => void }) {
  if (neighbors.position === null) return null
  return (
    <div className="flex items-center justify-center gap-1" role="group" aria-label="Browse the collection">
      <Button type="button" variant="ghost" size="icon" disabled={!neighbors.previous} onClick={() => onStep("previous")} aria-label="Previous book">
        <ChevronLeft aria-hidden="true" />
      </Button>
      <span className="numeric min-w-16 text-center text-xs text-muted-foreground" aria-live="polite">
        {neighbors.position} of {neighbors.total}
      </span>
      <Button type="button" variant="ghost" size="icon" disabled={!neighbors.next} onClick={() => onStep("next")} aria-label="Next book">
        <ChevronRight aria-hidden="true" />
      </Button>
    </div>
  )
}

function Headline({ book }: { book: Book }) {
  return (
    <>
      {book.series_name && (
        <p className="eyebrow mb-2">
          {book.series_name}
          {book.series_index !== null && ` · No. ${book.series_index}`}
        </p>
      )}
      <h2 className="font-display text-headline leading-[1.08] font-medium text-balance">{book.title}</h2>
      {book.subtitle && <p className="mt-1.5 font-display text-lg text-muted-foreground italic">{book.subtitle}</p>}
      {book.authors.length > 0 && <p className="mt-2 text-sm font-medium">{book.authors.join(", ")}</p>}
    </>
  )
}

function Labels({ book }: { book: Book }) {
  const chips = [...book.categories, ...book.tags].filter((v, i, all) => all.indexOf(v) === i).slice(0, 10)
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {book.rating !== null && <RatingStars value={book.rating} size={15} showNumber />}
        {book.rarity && <RarityBadge rarity={book.rarity} />}
        {book.read_status && <Badge variant="outline">{humanize(book.read_status)}</Badge>}
        {book.is_signed && <Badge variant="brass">Signed</Badge>}
        {book.is_first_edition && <Badge variant="brass">First edition</Badge>}
      </div>
      {chips.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Tags and categories">
          {chips.map((t) => (
            <li key={t}>
              <Badge variant="secondary">{t}</Badge>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

interface BodyProps {
  book: Book
  neighbors: Neighbors
  direction: 1 | -1
  onStep: (to: "next" | "previous") => void
  onDeleted: () => void
}

/** Touch swipes step through the collection; vertical drags are left to scrolling and to the drawer. */
function useSwipe(onIntent: (intent: Exclude<SwipeIntent, null>) => void) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null)
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const blocked = e.pointerType === "mouse" || (e.target instanceof Element && e.target.closest(INTERACTIVE))
      start.current = blocked ? null : { x: e.clientX, y: e.clientY, t: performance.now() }
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const s = start.current
      start.current = null
      if (!s) return
      const dx = e.clientX - s.x
      const intent = swipeIntent({ x: dx, y: e.clientY - s.y }, (dx / Math.max(1, performance.now() - s.t)) * 1000)
      if (intent) onIntent(intent)
    },
    onPointerCancel: () => void (start.current = null),
  }
}

export function PreviewBody({ book, neighbors, direction, onStep, onDeleted }: BodyProps) {
  const reduced = useReducedMotion()
  const swipe = useSwipe(onStep)
  const spine = book.spine_color ?? "#6e1f2a"
  return (
    <motion.div
      key={book.id}
      initial={reduced ? { opacity: 0 } : { opacity: 0, x: direction * 28 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="grid min-h-0 sm:grid-cols-[15.5rem_1fr]"
      style={{ touchAction: "pan-y" }}
      {...swipe}
    >
      <div
        className="relative flex flex-col items-center justify-center gap-3 overflow-hidden px-8 py-4 sm:py-8"
        style={{ backgroundImage: `radial-gradient(ellipse 90% 70% at 50% 38%, color-mix(in oklab, ${spine} 34%, transparent), transparent 75%), var(--texture-noise)`, backgroundColor: "var(--sunken)" }}
      >
        <TiltCover book={book} layoutId={`cover-${book.id}`} className="w-28 sm:w-full" max={12} solid priority sizes="(max-width: 640px) 128px, 248px" />
        <Stepper neighbors={neighbors} onStep={onStep} />
      </div>
      <div className="min-w-0 p-5 sm:p-7 sm:pr-12">
        <Headline book={book} />
        <Labels book={book} />
        {book.summary && <ExpandableText key={book.id} text={book.summary} className="mt-4" />}
        <div className="mt-4">
          <KeyFacts book={book} />
        </div>
        <div className="sticky bottom-0 -mx-5 mt-5 border-t border-border bg-popover px-5 py-3 sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
          <BookActions book={book} context="preview" onDeleted={onDeleted} />
        </div>
      </div>
    </motion.div>
  )
}
