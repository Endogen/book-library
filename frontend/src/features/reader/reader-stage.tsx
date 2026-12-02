"use client"

import type { MotionValue } from "motion/react"
import type { Book } from "@/lib/api/schemas"
import type { Cloth } from "@/lib/book-visuals"
import { BOARD } from "./book/book"
import { BookView } from "./book/book-view"
import { LoadingBook } from "./reader-states"
import type { DocumentSource } from "./sources/types"
import type { TurnController } from "./use-turn"
import type { useDocumentSearch, useReaderView } from "./use-reader-state"

interface StageProps {
  stageRef: (node: HTMLDivElement | null) => void
  view: ReturnType<typeof useReaderView>
  source: DocumentSource
  search: ReturnType<typeof useDocumentSearch>
  turn: TurnController
  cloth: Cloth
  book: Book
  intro: MotionValue<number> | null
  playing: boolean
  skip: () => void
  fadeKey: number | null
  bookmarked: boolean
}

function Ribbon({ left }: { left: number }) {
  return <div aria-hidden="true" className="rd-ribbon pointer-events-none absolute z-20 w-[22px]" style={{ top: -BOARD.top + 2, height: 64, left }} />
}

function ribbonLeft(view: StageProps["view"]): number {
  const onRightPage = view.mode === "spread" && view.lead % 2 === 0
  return onRightPage ? view.box.width * 1.84 : view.box.width * 0.84
}

/** The book on the desk, with its bookmark ribbon. */
function OpenedBook({ view, source, search, turn, cloth, book, intro, fadeKey, ribbon }: Omit<StageProps, "stageRef" | "playing" | "skip" | "bookmarked"> & { ribbon: boolean }) {
  const { mode, box } = view
  const read = view.pageCount > 1 ? view.lead / (view.pageCount - 1) : 0
  return (
    <div data-book className="relative" style={{ width: mode === "spread" ? box.width * 2 : box.width, height: box.height }}>
      <BookView source={source} pageCount={view.pageCount} mode={mode} page={box} pad={view.pad} spread={view.spread} readFraction={read} query={search.highlight} turn={turn} cloth={cloth} coverBook={book} intro={intro} fadeKey={fadeKey} />
      {ribbon && <Ribbon left={ribbonLeft(view)} />}
    </div>
  )
}

/** The desk the book lies on: it owns the pointer gestures, the book itself and the "laying out" hint. */
export function ReaderStage({ stageRef, view, playing, skip, bookmarked, ...rest }: StageProps) {
  const ribbon = bookmarked && !playing && rest.turn.state.phase === "idle"
  return (
    <div
      ref={stageRef}
      className="absolute inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] bottom-[calc(3.25rem+env(safe-area-inset-bottom))] grid touch-pan-y place-items-center overflow-x-clip select-text"
      onPointerDownCapture={() => playing && skip()}
      {...rest.turn.bind}
    >
      {view.ready ? <OpenedBook view={view} ribbon={ribbon} {...rest} /> : <LoadingBook book={rest.book} caption="Setting the type…" />}
      {view.ready && !view.status.settled && (
        <p className="pointer-events-none absolute bottom-1 text-[0.7rem] tracking-wide text-[var(--rd-muted)]" role="status">
          Laying out pages…
        </p>
      )}
    </div>
  )
}
