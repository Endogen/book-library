"use client"

import { cubicBezier, motionValue, useTransform, type MotionValue } from "motion/react"
import { memo, type ReactNode } from "react"
import { BookCover, type CoverBookLike } from "@/components/codex/BookCover"
import type { Cloth } from "@/lib/book-visuals"
import type { LayoutMode } from "../engine/spread"
import { turnPages } from "../engine/spread"
import type { DocumentSource } from "../sources/types"
import type { TurnController } from "../use-turn"
import { BOARD, Book, MAX_STACK, type LeafSpec } from "./book"
import { BlankPaper, Endpaper, PageFace } from "./faces"

/** An intro value that is already finished: used when no cover animation is playing. */
const DONE = motionValue(1)
const COVER_EASE = cubicBezier(0.5, 0, 0.2, 1)

interface ViewProps {
  source: DocumentSource
  pageCount: number
  mode: LayoutMode
  page: { width: number; height: number }
  pad: { x: number; y: number }
  /** Current spread (see engine/spread). */
  spread: number
  /** Fraction of the book that lies on the left (read), 0..1. */
  readFraction: number
  query: string
  turn: TurnController
  cloth: Cloth
  coverBook: CoverBookLike
  /** Cover-opening animation 0 (closed) .. 1 (open); null once it has played. */
  intro: MotionValue<number> | null
  /** Re-keys the static pages for the reduced-motion cross-fade. */
  fadeKey: number | null
}

interface FaceContext {
  source: DocumentSource
  pageCount: number
  page: { width: number; height: number }
  pad: { x: number; y: number }
  query: string
  cloth: Cloth
}

function renderFace(c: FaceContext, index: number, side: "left" | "right"): ReactNode {
  const { width, height } = c.page
  if (index < 0) return side === "left" ? <Endpaper width={width} height={height} side={side} tint={c.cloth.base} /> : <BlankPaper width={width} height={height} side={side} />
  if (index >= c.pageCount) return <BlankPaper width={width} height={height} side={side} />
  const padded = c.source.padded
  return (
    <PageFace width={width} height={height} side={side} pad={padded ? c.pad : null} folio={padded ? index + 1 : null}>
      {c.source.renderPage(index, c.query)}
    </PageFace>
  )
}

function useCoverLeaf({ c, intro, coverBook }: { c: FaceContext; intro: MotionValue<number>; coverBook: CoverBookLike }): LeafSpec {
  const progress = useTransform(intro, [0.3, 1], [0, 1], { ease: COVER_EASE })
  const w = c.page.width + BOARD.x
  const h = c.page.height + BOARD.top + BOARD.bottom
  return {
    progress,
    box: { dy: -BOARD.top, w, h },
    front: (
      <div className="relative" style={{ width: w, height: h, backgroundColor: c.cloth.base }}>
        <BookCover book={coverBook} alt="" elevation="none" priority className="aspect-auto! h-full" />
        <div className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(to right, rgb(0 0 0 / 0.3), transparent 8%)" }} />
      </div>
    ),
    back: <Endpaper width={w} height={h} side="left" tint={c.cloth.base} />,
  }
}

function useIntroStyle(intro: MotionValue<number>, mode: LayoutMode, pageWidth: number) {
  const x = useTransform(intro, [0.3, 1], [mode === "spread" ? -pageWidth / 2 : 0, 0], { ease: COVER_EASE })
  const rotateY = useTransform(intro, [0, 0.62], [-17, 0])
  const rotateX = useTransform(intro, [0, 0.62], [9, 0])
  const scale = useTransform(intro, [0, 0.3], [0.9, 1])
  const y = useTransform(intro, [0, 0.3], [26, 0])
  return { x, y, rotateX, rotateY, scale, transformStyle: "preserve-3d" as const }
}

interface Sheets {
  left: ReactNode
  right: ReactNode
  leaf: LeafSpec | null
}

/** What lies on the desk right now: the two resting pages, plus the leaf in the air while turning. */
function sheetsOf(ctx: FaceContext, mode: LayoutMode, spread: number, turn: TurnController): Sheets {
  const spreadMode = mode === "spread"
  const { state } = turn
  if (state.phase !== "drag" && state.phase !== "settle") {
    return { left: spreadMode ? renderFace(ctx, 2 * spread - 1, "left") : null, right: renderFace(ctx, spreadMode ? 2 * spread : spread, "right"), leaf: null }
  }
  const t = turnPages(spread, state.dir, mode)
  return {
    left: spreadMode ? renderFace(ctx, t.leftStatic, "left") : null,
    right: renderFace(ctx, t.rightStatic, "right"),
    leaf: { progress: turn.progress, front: renderFace(ctx, t.leafFront, "right"), back: renderFace(ctx, t.leafBack, "left") },
  }
}

export const BookView = memo(function BookView(props: ViewProps) {
  const { source, pageCount, mode, page, pad, spread, readFraction, query, turn, cloth, coverBook, intro, fadeKey } = props
  const ctx: FaceContext = { source, pageCount, page, pad, query, cloth }
  const playing = intro !== null
  const introValue = intro ?? DONE
  const introStyle = useIntroStyle(introValue, mode, page.width)
  const coverLeaf = useCoverLeaf({ c: ctx, intro: introValue, coverBook })

  const { left, right, leaf } = playing ? { left: null, right: renderFace(ctx, 0, "right"), leaf: coverLeaf } : sheetsOf(ctx, mode, spread, turn)

  const read = Math.min(1, Math.max(0, readFraction))
  return (
    <Book
      mode={mode}
      page={page}
      left={left}
      right={right}
      leaf={leaf}
      stackLeft={playing ? 0 : Math.round(MAX_STACK * read * 10) / 10}
      stackRight={Math.round(MAX_STACK * (1 - read) * 10) / 10}
      cloth={cloth}
      style={playing ? introStyle : undefined}
      fadeKey={fadeKey}
    />
  )
})
