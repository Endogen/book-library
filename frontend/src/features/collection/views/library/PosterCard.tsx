"use client"

import { memo, useId, useSyncExternalStore, type CSSProperties, type MouseEvent, type PointerEvent } from "react"
import { BookCover } from "@/components/codex/BookCover"
import { RatingStars } from "@/components/codex/RatingStars"
import type { BookSummary } from "@/lib/api/schemas"
import { clothFor } from "@/lib/book-visuals"
import { humanize } from "@/lib/filters/codec"
import { SelectMark, authorLine } from "../shared"
import { edgeThickness } from "./grid-layout"
import { FlagChips, RarityGem, ReadingHairline, StatusRibbon } from "./PosterBadges"
import { usePosterPointer } from "./use-poster-pointer"
import "./library.css"

export interface PosterHandlers {
  onActivate: (book: BookSummary, e: MouseEvent) => void
  onPointerEnter?: (book: BookSummary, e: PointerEvent) => void
  onPointerLeave?: (book: BookSummary) => void
}

interface PosterCardProps extends PosterHandlers {
  book: BookSummary
  /** Cover width in px (the card is as wide). */
  width: number
  active: boolean
  selected: boolean
  selecting: boolean
  tabbable: boolean
  row: number
  col: number
  /** Extra positioning for virtualised rails. */
  style?: CSSProperties
}

/**
 * Which poster owns the shared-element id of its cover. The smart rails show one book in several rails, and two mounted
 * covers with the same layoutId cross-fade into each other, which left the later ones invisible. The poster that is clicked
 * to open the preview takes the id (the preview morphs from it and back); until then no poster has one.
 */
const morphOwner = { id: null as string | null, listeners: new Set<() => void>() }
const subscribeMorph = (listener: () => void) => {
  morphOwner.listeners.add(listener)
  return () => void morphOwner.listeners.delete(listener)
}
function claimMorph(id: string) {
  if (morphOwner.id === id) return
  morphOwner.id = id
  morphOwner.listeners.forEach((l) => l())
}

const labelOf = (book: BookSummary) => `${book.title}${book.authors.length ? ` by ${authorLine(book)}` : ""}`

function InfoStrip({ book }: { book: BookSummary }) {
  return (
    <span className="cx-info">
      <span className="font-display line-clamp-2 block text-[0.8125rem] leading-snug font-medium">{book.title}</span>
      {book.authors.length > 0 && <span className="mt-0.5 block truncate text-[0.6875rem] opacity-75">{authorLine(book)}</span>}
      <span className="mt-1.5 flex items-center justify-between gap-1">
        <RatingStars value={book.rating} size={11} />
        <span className="small-caps text-[0.6875rem] font-semibold text-[#e1c37a]">
          {book.rarity && book.rarity !== "common" ? humanize(book.rarity) : book.read_status ? humanize(book.read_status) : ""}
        </span>
      </span>
    </span>
  )
}

function PosterCardView({ book, width, active, selected, selecting, tabbable, row, col, style: itemStyle, ...handlers }: PosterCardProps) {
  const pointer = usePosterPointer()
  const instance = useId()
  const owns = useSyncExternalStore(subscribeMorph, () => morphOwner.id === instance, () => false)
  const cloth = clothFor(book).base
  const style = { "--t": `${edgeThickness(book.page_count)}px`, "--cloth": cloth } as CSSProperties
  const height = Math.round(width * 1.5)
  return (
    <li role="listitem" className="relative list-none" style={{ width, ...itemStyle }}>
      <button
        type="button"
        data-poster=""
        data-id={book.id}
        data-row={row}
        data-col={col}
        data-active={active}
        data-selected={selected}
        aria-label={labelOf(book)}
        aria-pressed={selecting ? selected : undefined}
        tabIndex={tabbable ? 0 : -1}
        onPointerEnter={(e) => handlers.onPointerEnter?.(book, e)}
        onPointerMove={pointer.onPointerMove}
        onPointerLeave={(e) => {
          pointer.onPointerLeave(e)
          handlers.onPointerLeave?.(book)
        }}
        onClick={(e) => {
          // flatten for the preview morph only when this click opens it; selecting keeps the hover pose
          if (!selecting && !(e.shiftKey || e.metaKey || e.ctrlKey)) {
            claimMorph(instance)
            pointer.settle(e.currentTarget)
          }
          handlers.onActivate(book, e)
        }}
        className="cx-poster"
        style={style}
      >
        <span className="cx-stage">
          <span className="cx-shadow" />
          <span className="cx-card">
            <span className="cx-front" style={{ height }}>
              <BookCover book={book} layoutId={owns ? `cover-${book.id}` : null} alt="" elevation="none" sizes={`${Math.ceil(width * 2)}px`} className="aspect-auto size-full" />
              <span className="cx-sheen" />
              <span className="cx-glare" />
              <FlagChips book={book} />
              <ReadingHairline book={book} />
              <InfoStrip book={book} />
            </span>
            <span className="cx-edge cx-edge-r" />
            <span className="cx-edge cx-edge-l" />
            <span className="cx-edge cx-edge-t" />
            <span className="cx-edge cx-edge-b" />
            {/* selection ring, gem and ribbon live in the card's own transform (the cover's plane): they lift, scale and tilt with it */}
            <span className="cx-ring" data-selection-ring="" />
            <span className="cx-mark">{selecting ? <SelectMark selected={selected} /> : <RarityGem rarity={book.rarity} />}</span>
            <span className="cx-ribbon">
              <StatusRibbon status={book.read_status} />
            </span>
          </span>
        </span>
        <span className="mt-2.5 block min-w-0">
          <span className="cx-caption-title font-display block truncate text-[0.875rem] leading-tight font-medium">{book.title}</span>
          {width >= 118 && book.authors.length > 0 && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{authorLine(book)}</span>}
        </span>
      </button>
    </li>
  )
}

export const PosterCard = memo(PosterCardView)
