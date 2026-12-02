"use client"

import { motion, useReducedMotion, type Transition } from "motion/react"
import { memo, type FocusEvent, type MouseEvent, type PointerEvent } from "react"
import { BookCover } from "@/components/codex/BookCover"
import { clothFor } from "@/lib/book-visuals"
import { spring } from "@/lib/motion"
import { SelectMark } from "../shared"
import type { ShelfItem } from "./pack"
import { ShelfSpine } from "./ShelfSpine"

const PERSPECTIVE = 2000
/** How far a pulled-out book comes forward and how far it turns to show its cover. */
const PULL = { z: 110, rotateY: -26, y: -8 }
const INSTANT: Transition = { duration: 0 }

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

function Faces({ item, active }: { item: ShelfItem; active: boolean }) {
  const { width, height, depth, book } = item
  const left = (width - depth) / 2
  return (
    <div className="absolute inset-0 [transform-style:preserve-3d]" style={{ transform: `translateZ(${-depth / 2}px)` }}>
      <div className="cx-face" style={{ inset: 0, transform: `translateZ(${depth / 2}px)` }}>
        <ShelfSpine book={book} width={width} height={height} />
      </div>
      <div className="cx-face cx-top" style={{ left: 0, width, height: depth, top: (height - depth) / 2, transform: `rotateX(90deg) translateZ(${height / 2}px)` }} />
      {active && (
        <>
          <div className="cx-face cx-cover-face" style={{ left, width: depth, height, transform: `rotateY(90deg) translateZ(${width / 2}px)` }}>
            <BookCover book={book} alt="" elevation="none" sizes="160px" className="aspect-auto size-full" />
          </div>
          <div className="cx-face cx-cover-face" style={{ left, width: depth, height, transform: `rotateY(-90deg) translateZ(${width / 2}px)` }} />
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
        aria-label={label}
        aria-pressed={selecting ? selected : undefined}
        tabIndex={tabbable ? 0 : -1}
        onPointerEnter={(e) => handlers.onPointerEnter(book.id, e)}
        onPointerLeave={() => handlers.onPointerLeave(book.id)}
        onFocus={(e) => handlers.onFocus(book.id, e)}
        onBlur={() => handlers.onBlur(book.id)}
        onClick={(e) => handlers.onClick(item, e)}
        className="absolute inset-0 outline-none"
        style={{ perspective: PERSPECTIVE, perspectiveOrigin: `${rowWidth / 2 - item.x}px ${-item.height * 0.5}px` }}
      >
        <motion.span
          className="cx-box"
          initial={false}
          animate={pose(active, selected, item.lean, edge, reduce)}
          transition={reduce ? INSTANT : spring.book}
          style={{ transformOrigin: item.lean ? "100% 100%" : "50% 100%", ["--cloth" as string]: cloth }}
        >
          <Faces item={item} active={active} />
        </motion.span>
        <span className="cx-focus" />
      </button>
      {selecting && <SelectMark selected={selected} className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2" />}
    </motion.div>
  )
}

export const ShelfBookItem = memo(ShelfBookView)
