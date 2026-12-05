"use client"

import { motion, useReducedMotion, type Transition } from "motion/react"
import { memo, useMemo, useState, type CSSProperties, type FocusEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react"
import { clothFor, imageSrc } from "@/lib/book-visuals"
import { spring } from "@/lib/motion"
import { SelectMark } from "../shared"
import { BackBoard } from "./BackBoard"
import { faceFrame, faceMatrix, flatBox, matrix3d, silhouetteBox, type BoxSize, type Camera, type FaceName, type FlatBox, type FlatFace } from "./box"
import { EYE_Y, PERSPECTIVE, faceShade, restDepth, viewAngle, viewFace } from "./faces"
import type { ShelfItem } from "./pack"
import { ShelfSpine } from "./ShelfSpine"

/** How far a pulled-out book comes forward and how far it turns to show its cover. */
const PULL = { z: 110, rotateY: -26, y: -8 }
const INSTANT: Transition = { duration: 0 }
/**
 * The book's spring, run until it is really still: by default a spring stops within half a unit and jumps the rest, which
 * on a deep book turned by half a degree moves its far corners a pixel and a half in the last frame.
 */
const BOOK_SPRING: Transition = { ...spring.book, restDelta: 0.005, restSpeed: 0.05 }
/** Narrower than this (px) a back board is just its foil frame: blurb lines and a barcode would only shimmer. */
const THIN_BACK = 6
/** A book sliding back onto the shelf stays in front of its neighbours (the pulled-out one is at 5000) until it is home. */
const SETTLING_Z = 4999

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

/** The cover art as a plain image filling the cover board (no wrapper, no blur-up: dozens are on screen). Same element resting and moving. */
function CoverArt({ book }: { book: ShelfItem["book"] }) {
  if (!book.cover_image_id) return <i className="cx-back-frame" />
  return (
    // eslint-disable-next-line @next/next/no-img-element -- thumbnail from the backend image route
    <img src={imageSrc(book.cover_image_id, 160)} alt="" draggable={false} loading="lazy" decoding="async" className="absolute inset-0 size-full max-w-none object-cover" />
  )
}

const quadAttr = (face: FlatFace | undefined) => face?.local.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(" ")

/** Where a face element goes: its 3D plane while the book moves, its projected quad (2D, clipped) while it rests. */
function placement(box: BoxSize, name: FaceName, solid: boolean, flat: FlatFace | undefined): CSSProperties {
  const [width, height] = faceFrame(box, name).size
  if (solid) return { width, height, transform: matrix3d(faceMatrix(box, name)) }
  if (name === "spine" || !flat) return { width, height }
  return { width, height, transform: flat.transform, clipPath: flat.clip }
}

function backWidth(face: FlatFace | undefined): number {
  if (!face) return Infinity
  const xs = face.quad.map((p) => p[0])
  return Math.max(...xs) - Math.min(...xs)
}

interface FacesProps {
  item: ShelfItem
  /** Real 3D faces (the book is moving) or the flat projection (at rest). */
  solid: boolean
  flat: FlatBox
  shade: number
}

/**
 * The book as a box (geometry in `box.ts`). At rest the faces that turn toward the viewer are drawn flat, projected and
 * clipped to their exact quads over a silhouette in the cloth colour (so no anti-aliased seam can show the shelf through);
 * while the book moves, every face is a real 3D plane and the browser culls the ones facing away. Every face keeps its
 * element (and its image) across the switch: they are keyed, only their placement changes.
 */
function Faces({ item, solid, flat, shade }: FacesProps) {
  const { width, height, depth, book } = item
  const box = { width, height, depth }
  const byName = new Map(flat.faces.map((f) => [f.name, f]))
  const shown = (name: FaceName) => solid || byName.has(name)
  const face = (name: FaceName, className: string, children: ReactNode) =>
    shown(name) && (
      <div key={name} className={`cx-face ${className}`} data-face={name} data-quad={solid ? undefined : quadAttr(byName.get(name))} style={{ ...placement(box, name, solid, byName.get(name)), ["--shade" as string]: shade }}>
        {children}
      </div>
    )
  const core = silhouetteBox(flat.silhouette)
  return (
    <div className="cx-faces" data-solid={solid}>
      {!solid && <i key="core" className="cx-core" style={{ left: core.left, top: core.top, width: core.width, height: core.height, clipPath: core.clip }} />}
      {face("cover", "cx-cover-face", <CoverArt book={book} />)}
      {face("back", "cx-back-face", backWidth(byName.get("back")) < THIN_BACK ? <i className="cx-back-frame" /> : <BackBoard book={book} />)}
      {face("top", "cx-top", null)}
      {face("spine", "", <ShelfSpine book={book} width={width} height={height} />)}
    </div>
  )
}

/** The pose `.cx-box` animates to; `--k` is how deep the box is drawn (resting books are cut to `restDepth`, see faces.ts). */
function pose(active: boolean, selected: boolean, lean: number, edge: number, reduce: boolean, restK: number) {
  if (active && !reduce) return { ...PULL, x: edge, rotateZ: 0, "--k": 1 }
  if (active || selected) return { z: 0, rotateY: 0, y: -10, x: 0, rotateZ: 0, "--k": active ? 1 : restK }
  return { z: 0, rotateY: 0, y: 0, x: 0, rotateZ: lean, "--k": restK }
}

/**
 * Whether the book is drawn as a solid 3D box: while pulled out AND until it has slid all the way back (the flat drawing is
 * only right at rest). Derived during render, so the frame the book is let go is still solid.
 */
function useSolid(active: boolean) {
  const [settling, setSettling] = useState(false)
  const [wasActive, setWasActive] = useState(active)
  if (wasActive !== active) {
    setWasActive(active)
    setSettling(!active)
  }
  return { solid: active || settling, settling: settling && !active, onRest: () => setSettling(false) }
}

/**
 * One spine on the shelf: a real button (keyboard, screen readers) around the book's box (flat at rest, 3D while it moves).
 * The hit area never moves, so the book can swing out under the pointer without flicker.
 */
function ShelfBookView({ item, rowWidth, zIndex, shift, edge, active, selected, selecting, tabbable, row, col, label, ...handlers }: ShelfBookProps) {
  const reduce = !!useReducedMotion()
  const { book } = item
  const cloth = clothFor(book).base
  const { distance } = viewFace(item.x, item.width, rowWidth / 2)
  // the vanishing point is the middle of the shelf, above the books: the same camera for the 3D box (CSS) and the flat one (box.ts)
  const camera = useMemo<Camera>(() => ({ perspective: PERSPECTIVE, originX: rowWidth / 2 - item.x, originY: EYE_Y * item.height }), [rowWidth, item.x, item.height])
  const restK = restDepth(item.depth) / item.depth
  const flat = useMemo(() => flatBox({ width: item.width, height: item.height, depth: item.depth }, restK, camera), [item.width, item.height, item.depth, restK, camera])
  const { solid, settling, onRest } = useSolid(active)
  return (
    <motion.div
      className="cx-book"
      initial={false}
      animate={{ x: reduce ? 0 : shift }}
      transition={reduce ? INSTANT : spring.smooth}
      style={{ left: item.x, width: item.width, height: item.height, zIndex: settling ? SETTLING_Z : zIndex }}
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
        style={{ perspective: camera.perspective, perspectiveOrigin: `${camera.originX}px ${camera.originY}px` }}
      >
        <motion.span
          className="cx-box"
          initial={false}
          data-solid={solid}
          animate={pose(active, selected, item.lean, edge, reduce, restK)}
          transition={reduce ? INSTANT : BOOK_SPRING}
          onAnimationComplete={() => !active && onRest()}
          style={{ transformOrigin: item.lean ? "100% 100%" : "50% 100%", ["--cloth" as string]: cloth }}
        >
          <Faces item={item} solid={solid} flat={flat} shade={faceShade(viewAngle(distance))} />
          {/* ring and badge share the box's transform: they lean, lift and swing out with the book */}
          <span className="cx-focus" data-selection-ring="" />
          {selecting && <SelectMark selected={selected} className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2" />}
        </motion.span>
      </button>
    </motion.div>
  )
}

export const ShelfBookItem = memo(ShelfBookView)
