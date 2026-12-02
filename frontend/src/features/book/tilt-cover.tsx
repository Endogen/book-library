"use client"

import { motion, useAnimationFrame, useMotionTemplate, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react"
import { useCallback, useRef, type PointerEvent } from "react"
import { BookCover, type CoverBookLike } from "@/components/codex/BookCover"
import type { Book, BookSummary } from "@/lib/api/schemas"
import { cn } from "@/lib/utils"
import { REST, driftTilt, thicknessRatio, tiltFromPoint } from "./lib/tilt"

type TiltBook = CoverBookLike & Pick<BookSummary, "page_count" | "dimensions"> & Partial<Pick<Book, "title">>

interface TiltCoverProps {
  book: TiltBook
  className?: string
  layoutId?: string
  sizes?: string
  /** Maximum tilt in degrees. */
  max?: number
  /** Show the book block (spine, page edges) so the cover reads as an object. */
  solid?: boolean
  /** Idle sway while nothing points at the cover. */
  drift?: boolean
  priority?: boolean
}

/** A solid book rests slightly turned so its spine and page block show. */
const SOLID_REST = { rx: -5, ry: 17, px: 0.5, py: 0.5 } as const
const SPRING = { stiffness: 170, damping: 16, mass: 0.7 } as const
const PAGE_EDGE = "repeating-linear-gradient(var(--edge-angle), #f6efdd 0 1.2px, #d8cdb0 1.2px 2.4px)"

/** A cover that tips towards the pointer with a moving highlight; optionally a full 3D book with visible thickness. */
export function TiltCover({ book, className, layoutId, sizes, max = 11, solid = false, drift = false, priority = false }: TiltCoverProps) {
  const reduced = useReducedMotion()
  const ref = useRef<HTMLDivElement>(null)
  const hovering = useRef(false)
  const base = solid ? SOLID_REST : REST
  const rx = useMotionValue(base.rx)
  const ry = useMotionValue(base.ry)
  const px = useMotionValue(0.5)
  const py = useMotionValue(0.5)
  const sRx = useSpring(rx, SPRING)
  const sRy = useSpring(ry, SPRING)
  const gx = useTransform(px, (v) => `${v * 100}%`)
  const gy = useTransform(py, (v) => `${v * 100}%`)
  const glare = useMotionTemplate`radial-gradient(circle at ${gx} ${gy}, rgb(255 255 255 / 0.34), transparent 55%)`
  const apply = useCallback(
    (t: typeof REST) => {
      rx.set(t.rx + base.rx)
      ry.set(t.ry + base.ry)
      px.set(t.px)
      py.set(t.py)
    },
    [rx, ry, px, py, base],
  )
  useAnimationFrame((time) => {
    if (drift && !reduced && !hovering.current) apply(driftTilt(time, max * 0.6))
  })
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (reduced || e.pointerType === "touch" || !ref.current) return
    hovering.current = true
    apply(tiltFromPoint(ref.current.getBoundingClientRect(), e.clientX, e.clientY, max))
  }
  const onLeave = () => {
    hovering.current = false
    if (!drift) apply(REST)
  }
  const ratio = thicknessRatio(book)
  const depth = `${(ratio * 100).toFixed(2)}cqw`
  const spine = book.spine_color ?? "#5e1a24"
  const face = (style: React.CSSProperties, className: string, key: string) => <div key={key} aria-hidden="true" className={cn("absolute [backface-visibility:hidden]", className)} style={style} />

  return (
    <div ref={ref} className={cn("relative [container-type:inline-size] [perspective:1100px]", className)} onPointerMove={onMove} onPointerLeave={onLeave} onPointerCancel={onLeave}>
      <motion.div className="relative [transform-style:preserve-3d] will-change-transform" style={{ rotateX: sRx, rotateY: sRy }}>
        <div className="relative [transform-style:preserve-3d]" style={solid ? { transform: `translateZ(calc(${depth} / 2))` } : undefined}>
          <BookCover book={book} layoutId={layoutId} elevation={solid ? "none" : "lifted"} alt="" sizes={sizes} priority={priority} />
          <motion.div aria-hidden="true" className="pointer-events-none absolute inset-0 mix-blend-soft-light" style={{ background: glare }} />
        </div>
        {solid && (
          <>
            {face({ left: `calc(100% - (${depth} / 2))`, top: 0, width: depth, height: "100%", transform: "rotateY(90deg)", background: PAGE_EDGE, ["--edge-angle" as string]: "90deg" }, "", "pages")}
            {face({ left: `calc(${depth} / -2)`, top: 0, width: depth, height: "100%", transform: "rotateY(-90deg)", background: `linear-gradient(90deg, rgb(0 0 0 / 0.28), transparent 40%, rgb(0 0 0 / 0.2)), ${spine}` }, "", "spine")}
            {face({ top: `calc(${depth} / -2)`, left: 0, height: depth, width: "100%", transform: "rotateX(90deg)", background: PAGE_EDGE, ["--edge-angle" as string]: "0deg" }, "", "top")}
            {face({ top: `calc(100% - (${depth} / 2))`, left: 0, height: depth, width: "100%", transform: "rotateX(-90deg)", background: PAGE_EDGE, ["--edge-angle" as string]: "0deg", filter: "brightness(0.8)" }, "", "bottom")}
            {face({ inset: 0, transform: `translateZ(calc(${depth} / -2)) rotateY(180deg)`, background: spine, filter: "brightness(0.7)" }, "", "back")}
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-[6%] -bottom-[3%] h-[7%] bg-black/40 blur-xl" style={{ transform: `translateZ(calc(${depth} / -2 - 2px))` }} />
          </>
        )}
      </motion.div>
    </div>
  )
}
