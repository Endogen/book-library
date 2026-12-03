"use client"

import { motion, useReducedMotion, type Transition } from "motion/react"
import { memo, type FocusEvent, type MouseEvent, type PointerEvent } from "react"
import { BookCover } from "@/components/codex/BookCover"
import { clothFor, imageSrc } from "@/lib/book-visuals"
import { spring } from "@/lib/motion"
import { SelectMark } from "../shared"
import { BackBoard } from "./BackBoard"
import { EYE_Y, PERSPECTIVE, boardShape, faceShade, restDepth, shownWidth, viewAngle, viewFace, type BoardShape, type BoardSide } from "./faces"
import { scaleForWidth, type ShelfItem } from "./pack"
import { ShelfSpine } from "./ShelfSpine"

/** How far a pulled-out book comes forward and how far it turns to show its cover. */
const PULL = { z: 110, rotateY: -26, y: -8 }
const INSTANT: Transition = { duration: 0 }
/** Narrower than this (px) a back board is just its foil frame: blurb lines and a barcode would only shimmer. */
const THIN_BACK = 6

export interface ShelfBookHandlers {
  onPointerEnter: (id: string, e: PointerEvent) => void
  onPointerLeave: (id: string) => void
  onFocus: (id: string, e: FocusEvent) => void
  onBlur: (id: string) => void
  onClick: (item: ShelfItem, e: MouseEvent) => void
}

interface ShelfBookProps extends ShelfBookHandlers {
  item: ShelfItem
  /** Row width, to aim every spine's vanishing point at the middle of the shelf. */
  rowWidth: number
  zIndex: number
  /** Horizontal nudge when a neighbour is pulled out. */
  shift: number
  /** Keeps a pulled-out book inside the cabinet at the shelf ends. */
  edge: number
  active: boolean
  selected: boolean
  selecting: boolean
  tabbable: boolean
  row: number
  col: number
  label: string
}

/**
 * The cover art as a plain image (no wrapper, no blur-up: dozens are on screen), drawn at the cover's own 2:3 shape and
 * squeezed to the strip with a scale, so rasters and SVGs alike show the whole cover foreshortened.
 */
function CoverArt({ book, width, height }: { book: ShelfItem["book"]; width: number; height: number }) {
  if (!book.cover_image_id) return <i className="cx-back-frame" />
  const natural = (height * 2) / 3
  return (
    // eslint-disable-next-line @next/next/no-img-element -- thumbnail from the backend image route
    <img
      src={imageSrc(book.cover_image_id, 160)}
      alt=""
      draggable={false}
      loading="lazy"
      decoding="async"
      className="absolute top-0 left-0 max-w-none object-cover"
      style={{ width: natural, height, transformOrigin: "0 0", transform: `scaleX(${width / natural})` }}
    />
  )
}

/**
 * A resting book's cover or back board: a flat strip beside the spine, cut to the trapezoid the board has in the shelf's
 * perspective (see `boardShape`). It is painted into the spine's own layer, so a shelf full of boards costs no extra layers.
 */
function Board({ book, side, shape, angle }: { book: ShelfItem["book"]; side: BoardSide; shape: BoardShape; angle: number }) {
  const cover = side === "cover"
  const style = {
    top: shape.top,
    width: shape.width,
    height: shape.height,
    clipPath: shape.polygon,
    ["--shade" as string]: faceShade(angle),
    ...(cover ? { left: "100%" } : { right: "100%" }),
  }
  return (
    <div className={cover ? "cx-strip cx-cover-face" : "cx-strip cx-back-face"} data-face={side} style={style}>
      <div className="absolute inset-0 overflow-hidden" style={{ transform: `skewY(${shape.skew}deg)`, transformOrigin: cover ? "0 50%" : "100% 50%" }}>
        {cover ? <CoverArt book={book} width={shape.width} height={shape.height} /> : shape.width < THIN_BACK ? <i className="cx-back-frame" /> : <BackBoard book={book} />}
      </div>
    </div>
  )
}

interface FacesProps {
  item: ShelfItem
  active: boolean
  side: BoardSide | null
  angle: number
  /** The board's strip beside the spine; null in the middle of the shelf. */
  shape: BoardShape | null
}

/**
 * The book as a box, spine toward the viewer. A resting book shows the board that turns toward the viewer as a flat strip
 * beside its spine; a pulled-out book swings out as a real box with both boards (the browser culls the one facing away).
 * The cover board is the book's right-hand face and the back board its left-hand face, hence cover left of the middle.
 */
function Faces({ item, active, side, angle, shape }: FacesProps) {
  const { width, height, depth, book } = item
  const full = { left: (width - depth) / 2, width: depth, height, ["--shade" as string]: faceShade(angle) }
  // a resting book's top face is cut off at `restDepth` (see faces.ts); the pulled-out one shows its full depth
  const topDepth = active ? depth : restDepth(depth)
  return (
    <div className="absolute inset-0 [transform-style:preserve-3d]" style={{ transform: `translateZ(${-depth / 2}px)` }}>
      <div className="cx-face" data-face="spine" style={{ inset: 0, transform: `translateZ(${depth / 2}px)` }}>
        <ShelfSpine book={book} width={width} height={height} />
        {!active && side && shape && <Board book={book} side={side} shape={shape} angle={angle} />}
      </div>
      <div
        className="cx-face cx-top"
        style={{ left: 0, width, height: topDepth, top: (height - topDepth) / 2, transform: `translateZ(${(depth - topDepth) / 2}px) rotateX(90deg) translateZ(${height / 2}px)` }}
      />
      {active && (
        <>
          <div className="cx-face cx-cover-face" data-face="cover" style={{ ...full, transform: `rotateY(90deg) translateZ(${width / 2}px)` }}>
            <BookCover book={book} alt="" elevation="none" sizes="160px" className="aspect-auto size-full" />
          </div>
          <div className="cx-face cx-back-face" data-face="back" style={{ ...full, transform: `rotateY(-90deg) translateZ(${width / 2}px)` }}>
            <BackBoard book={book} />
          </div>
        </>
      )}
    </div>
  )
}

function pose(active: boolean, selected: boolean, lean: number, edge: number, reduce: boolean) {
  if (active && !reduce) return { ...PULL, x: edge, rotateZ: 0 }
  if (active || selected) return { z: 0, rotateY: 0, y: -10, x: 0, rotateZ: 0 }
  return { z: 0, rotateY: 0, y: 0, x: 0, rotateZ: lean }
}

/**
 * One spine on the shelf: a real button (keyboard, screen readers) around a CSS-3D box.
 * The hit area never moves, so the book can swing out under the pointer without flicker.
 */
function ShelfBookView({ item, rowWidth, zIndex, shift, edge, active, selected, selecting, tabbable, row, col, label, ...handlers }: ShelfBookProps) {
  const reduce = !!useReducedMotion()
  const { book } = item
  const cloth = clothFor(book).base
  const { side, distance } = viewFace(item.x, item.width, rowWidth / 2)
  const shape = side ? boardShape(distance, item.height, shownWidth(distance, item.depth, scaleForWidth(rowWidth)), side, item.depth) : null
  return (
    <motion.div
      className="cx-book"
      initial={false}
      animate={{ x: reduce ? 0 : shift }}
      transition={reduce ? INSTANT : spring.smooth}
      style={{ left: item.x, width: item.width, height: item.height, zIndex }}
      data-selected={selected}
      data-active={active}
    >
      <button
        type="button"
        data-shelf-book=""
        data-id={book.id}
        data-row={row}
        data-col={col}
        data-lean={item.lean ? "" : undefined}
        aria-label={label}
        aria-pressed={selecting ? selected : undefined}
        tabIndex={tabbable ? 0 : -1}
        onPointerEnter={(e) => handlers.onPointerEnter(book.id, e)}
        onPointerLeave={() => handlers.onPointerLeave(book.id)}
        onFocus={(e) => handlers.onFocus(book.id, e)}
        onBlur={() => handlers.onBlur(book.id)}
        onClick={(e) => handlers.onClick(item, e)}
        className="absolute inset-0 outline-none"
        style={{ perspective: PERSPECTIVE, perspectiveOrigin: `${rowWidth / 2 - item.x}px ${EYE_Y * item.height}px` }}
      >
        <motion.span
          className="cx-box"
          initial={false}
          animate={pose(active, selected, item.lean, edge, reduce)}
          transition={reduce ? INSTANT : spring.book}
          style={{ transformOrigin: item.lean ? "100% 100%" : "50% 100%", ["--cloth" as string]: cloth }}
        >
          <Faces item={item} active={active} side={side} angle={viewAngle(distance)} shape={shape} />
          {/* ring and badge share the box's transform: they lean, lift and swing out with the book */}
          <span className="cx-focus" data-selection-ring="" />
          {selecting && <SelectMark selected={selected} className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2" />}
        </motion.span>
      </button>
    </motion.div>
  )
}

export const ShelfBookItem = memo(ShelfBookView)
