"use client"

import { motion, useTransform, type MotionStyle, type MotionValue } from "motion/react"
import type { ReactNode } from "react"
import type { Cloth } from "@/lib/book-visuals"
import { clamp01, shadowStrength } from "../engine/turn"
import type { LayoutMode } from "../engine/spread"
import { cn } from "@/lib/utils"

/** Cloth board margin around the pages (px). */
export const BOARD = { x: 11, top: 10, bottom: 12 } as const
export const MAX_STACK = 8

export interface LeafSpec {
  front: ReactNode
  back: ReactNode
  /** 0 = flat on the right, 1 = flat on the left. */
  progress: MotionValue<number>
  /** Box of the leaf relative to the page area it is hinged to (the cover is bigger than a page). */
  box?: { dy: number; w: number; h: number }
}

interface BookProps {
  mode: LayoutMode
  page: { width: number; height: number }
  /** Faces of the two static pages. `null` leaves the slot empty (the desk shows through). */
  left: ReactNode
  right: ReactNode
  leaf: LeafSpec | null
  stackLeft: number
  stackRight: number
  cloth: Cloth
  style?: MotionStyle
  /** Changes when the static pages change without a leaf (reduced-motion cross-fade). */
  fadeKey?: string | number | null
}

function Leaf({ spec, left, page }: { spec: LeafSpec; left: number; page: { width: number; height: number } }) {
  const { progress } = spec
  const rotate = useTransform(progress, (p) => -clamp01(p) * 180)
  const frontShade = useTransform(progress, [0, 0.5, 1], [0, 0.34, 0.34])
  const backShade = useTransform(progress, [0, 0.5, 1], [0.34, 0.34, 0])
  const box = spec.box ?? { dy: 0, w: page.width, h: page.height }
  return (
    <motion.div
      aria-hidden="true"
      className="absolute"
      style={{ left, top: box.dy, width: box.w, height: box.h, transformOrigin: "0% 50%", transformStyle: "preserve-3d", rotateY: rotate, willChange: "transform" }}
    >
      <div className="rd-leaf-face absolute inset-0">
        {spec.front}
        <motion.div className="pointer-events-none absolute inset-0 bg-black" style={{ opacity: frontShade }} />
        <motion.div className="pointer-events-none absolute inset-0" style={{ opacity: frontShade, background: "linear-gradient(to left, rgb(255 255 255 / 0.28), transparent 45%)" }} />
      </div>
      <div className="rd-leaf-face absolute inset-0" style={{ transform: "rotateY(180deg)" }}>
        {spec.back}
        <motion.div className="pointer-events-none absolute inset-0 bg-black" style={{ opacity: backShade }} />
        <motion.div className="pointer-events-none absolute inset-0" style={{ opacity: backShade, background: "linear-gradient(to right, rgb(255 255 255 / 0.22), transparent 45%)" }} />
      </div>
    </motion.div>
  )
}

/** Shadow the lifting leaf casts onto the page it is uncovering (right, early) and the one it is landing on (left, late). */
function CastShadows({ progress, mode, page, hingeX }: { progress: MotionValue<number>; mode: LayoutMode; page: { width: number; height: number }; hingeX: number }) {
  const right = useTransform(progress, (p) => Math.min(0.62, shadowStrength(p) * (1 - clamp01(p)) * 1.9))
  const left = useTransform(progress, (p) => Math.min(0.62, shadowStrength(p) * clamp01(p) * 1.9))
  return (
    <>
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute top-0"
        style={{ left: hingeX, width: page.width, height: page.height, opacity: right, background: "linear-gradient(to right, rgb(0 0 0 / 0.55), transparent 70%)" }}
      />
      {mode === "spread" && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute top-0"
          style={{ left: hingeX - page.width, width: page.width, height: page.height, opacity: left, background: "linear-gradient(to left, rgb(0 0 0 / 0.55), transparent 70%)" }}
        />
      )}
    </>
  )
}

function Edges({ spread, width, hingeX, stackLeft, stackRight }: { spread: boolean; width: number; hingeX: number; stackLeft: number; stackRight: number }) {
  return (
    <>
      {spread && <div aria-hidden="true" className="absolute inset-y-0" style={{ left: hingeX - 1, width: 2, background: "linear-gradient(to right, rgb(0 0 0 / 0.45), rgb(0 0 0 / 0.1))" }} />}
      {spread && stackLeft > 0 && <div aria-hidden="true" className="rd-stack-left absolute" style={{ left: -stackLeft, width: stackLeft, top: 3, bottom: -2 }} />}
      {stackRight > 0 && <div aria-hidden="true" className="rd-stack-right absolute" style={{ left: width, width: stackRight, top: 3, bottom: -2 }} />}
    </>
  )
}

function Resting({ spread, left, right, page, hingeX, fadeKey }: Pick<BookProps, "left" | "right" | "page" | "fadeKey"> & { spread: boolean; hingeX: number }) {
  const fading = fadeKey !== null && fadeKey !== undefined
  const slot = (x: number, node: ReactNode) => (
    <div className="absolute top-0" style={{ left: x, width: page.width, height: page.height }}>
      {node}
    </div>
  )
  return (
    <div key={fadeKey ?? "static"} className={cn("absolute inset-0", fading && "rd-crossfade")}>
      {spread && left !== null && slot(0, left)}
      {right !== null && slot(hingeX, right)}
    </div>
  )
}

/**
 * The open book: cloth boards, two stacks of page edges (thicker on the side with more pages left),
 * two static pages and, while turning, the hinged leaf with its cast shadows.
 */
export function Book({ mode, page, left, right, leaf, stackLeft, stackRight, cloth, style, fadeKey }: BookProps) {
  const spread = mode === "spread"
  const width = spread ? page.width * 2 : page.width
  const hingeX = spread ? page.width : 0
  return (
    <motion.div className="relative" style={{ width, height: page.height, perspective: 2600, perspectiveOrigin: "50% 38%", ...style }}>
      <div aria-hidden="true" className="rd-board absolute" style={{ left: -BOARD.x, right: -BOARD.x, top: -BOARD.top, bottom: -BOARD.bottom, backgroundColor: cloth.base }} />
      <Edges spread={spread} width={width} hingeX={hingeX} stackLeft={stackLeft} stackRight={stackRight} />
      <Resting spread={spread} left={left} right={right} page={page} hingeX={hingeX} fadeKey={fadeKey} />
      {leaf && <CastShadows progress={leaf.progress} mode={mode} page={page} hingeX={hingeX} />}
      {leaf && <Leaf spec={leaf} left={hingeX} page={page} />}
    </motion.div>
  )
}
