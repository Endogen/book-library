"use client"

import { AnimatePresence, motion } from "motion/react"
import { useId, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react"
import { Button } from "@/components/ui/button"
import { spring, useMotionAllowed } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { MAX_RATING, RATING_STEP, ratingText, starTones, stepRating, valueAtPoint, type StarTone } from "./rating-model"

const STAR_POINTS = "12,1.5 14.9,8.6 22.5,9.1 16.6,14 18.5,21.5 12,17.4 5.5,21.5 7.4,14 1.5,9.1 9.1,8.6"

function Star({ tone, size, clipId }: { tone: StarTone; size: number; clipId: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" data-star="" className="shrink-0">
      <defs>
        <clipPath id={`${clipId}-s`}>
          <rect x="0" y="0" width={24 * tone.solid} height="24" />
        </clipPath>
        <clipPath id={`${clipId}-g`}>
          <rect x="0" y="0" width={24 * tone.ghost} height="24" />
        </clipPath>
      </defs>
      <polygon points={STAR_POINTS} fill="none" stroke="var(--rule-strong)" strokeWidth="1.2" strokeLinejoin="miter" />
      {tone.ghostKind !== "none" && tone.ghost > 0 && (
        <polygon
          points={STAR_POINTS}
          clipPath={`url(#${clipId}-g)`}
          fill="var(--brass)"
          fillOpacity={tone.ghostKind === "add" ? 0.5 : 0.2}
          stroke="var(--brass-text)"
          strokeOpacity={tone.ghostKind === "add" ? 0.7 : 0.35}
          strokeWidth="1.2"
          strokeLinejoin="miter"
        />
      )}
      {tone.solid > 0 && (
        <polygon
          points={STAR_POINTS}
          clipPath={`url(#${clipId}-s)`}
          fill="var(--brass)"
          stroke="var(--brass-text)"
          strokeWidth="1.2"
          strokeLinejoin="miter"
        />
      )}
    </svg>
  )
}

interface RatingStarsProps {
  value: number | null
  size?: number
  /** When provided the control is a keyboard + pointer adjustable slider (half-star steps). */
  onChange?: (value: number) => void
  /** Editable only: shows an explicit "Clear" button while a rating is set. Clicking a star never clears. */
  onClear?: () => void
  className?: string
  /** Show the numeric value next to the stars. */
  showNumber?: boolean
}

const display = (n: number) => n.toFixed(1)

/** A star's outer box stays unscaled: it is what the pointer is measured against, so effects can never move a hit area. */
function StarSlot({ index, size, tone, hot, hovering, lit, pop, fx, setRef, clipId }: {
  index: number
  size: number
  tone: StarTone
  hot: boolean
  hovering: boolean
  lit: boolean
  pop: number
  fx: boolean
  setRef: (el: HTMLSpanElement | null) => void
  clipId: string
}) {
  const star = <Star tone={tone} size={size} clipId={clipId} />
  if (!fx) return <span ref={setRef} data-star-slot="" className="relative inline-flex">{star}</span>
  const rising = hovering && lit
  return (
    <span ref={setRef} data-star-slot="" className="relative inline-flex">
      <AnimatePresence>
        {hot && (
          <motion.span
            key="glow"
            data-rating-fx="glow"
            aria-hidden="true"
            className="pointer-events-none absolute -inset-1"
            style={{ background: "radial-gradient(circle, color-mix(in oklab, var(--brass) 62%, transparent) 0%, transparent 68%)" }}
            initial={{ opacity: 0, scale: 0.55 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.18 } }}
            transition={{ duration: 0.2 }}
          />
        )}
        {hot && (
          <motion.span
            key="sparkle"
            data-rating-fx="sparkle"
            aria-hidden="true"
            className="pointer-events-none absolute -top-0.5 -right-0.5 size-1.5 bg-brass-text"
            initial={{ opacity: 1, scale: 0, rotate: 45 }}
            animate={{ opacity: [1, 1, 0], scale: [0, 1.1, 0.4], rotate: 45 }}
            transition={{ duration: 0.55, times: [0, 0.4, 1] }}
          />
        )}
      </AnimatePresence>
      <motion.span
        key={`${index}-${pop}`}
        className="relative inline-flex origin-center"
        initial={pop > 0 ? { scale: 1.3 } : false}
        animate={{ scale: rising ? 1.15 : 1 }}
        transition={{ ...spring.snappy, delay: rising ? Math.min(index * 0.02, 0.1) : 0 }}
      >
        {star}
      </motion.span>
      {pop > 0 && (
        <motion.svg
          key={`ring-${pop}`}
          data-rating-fx="ring"
          aria-hidden="true"
          viewBox="0 0 24 24"
          width={size}
          height={size}
          className="pointer-events-none absolute inset-0 overflow-visible"
          initial={{ opacity: 0.9, scale: 0.8 }}
          animate={{ opacity: 0, scale: 1.9 }}
          transition={{ duration: 0.45, ease: "easeOut" }}
        >
          <polygon points={STAR_POINTS} fill="none" stroke="var(--brass)" strokeWidth="1.4" strokeLinejoin="miter" />
        </motion.svg>
      )}
    </span>
  )
}

function ReadOnlyStars({ value, size, className, showNumber }: { value: number | null; size: number; className?: string; showNumber: boolean }) {
  const uid = useId().replace(/:/g, "")
  const label = value === null ? "Not rated" : `Rated ${value} out of ${MAX_RATING}`
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)} role="img" aria-label={label}>
      <span className="relative inline-flex gap-0.5">
        {Array.from({ length: MAX_RATING }, (_, i) => (
          <Star key={i} tone={starTones(i, value ?? 0, null)} size={size} clipId={`${uid}-${i}`} />
        ))}
      </span>
      {showNumber && value !== null && <span className="numeric text-xs font-semibold">{display(value)}</span>}
    </span>
  )
}

/** Pointer, keyboard and effect state of the editable control. */
function useRatingEditor(current: number, onChange: (value: number) => void) {
  const slots = useRef<(HTMLSpanElement | null)[]>([])
  const [hover, setHover] = useState<number | null>(null)
  const [pop, setPop] = useState({ count: 0, index: -1 })
  const [shine, setShine] = useState(0)

  const valueAt = (clientX: number) => valueAtPoint(clientX, slots.current.filter((el) => el !== null).map((el) => el.getBoundingClientRect()))
  const commit = (next: number) => {
    if (next === current) return
    onChange(next)
    if (next > 0) setPop((p) => ({ count: p.count + 1, index: Math.ceil(next) - 1 }))
    setShine((n) => n + 1)
  }
  const handlers = {
    onKeyDown: (e: KeyboardEvent) => {
      const next = stepRating(e.key, current)
      if (next === null) return
      e.preventDefault()
      commit(next)
    },
    // No hover on touch: a tap commits directly (click carries the tap's coordinates).
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (e.pointerType !== "touch") setHover(valueAt(e.clientX))
    },
    onPointerLeave: () => setHover(null),
    onPointerCancel: () => setHover(null),
    onClick: (e: MouseEvent<HTMLDivElement>) => {
      const next = valueAt(e.clientX)
      if (next !== null) commit(next)
    },
  }
  const setSlot = (i: number) => (el: HTMLSpanElement | null) => {
    slots.current[i] = el
  }
  const shown = hover ?? current
  const previewing = hover !== null && hover !== current
  const hotIndex = hover !== null && hover > 0 ? Math.ceil(hover) - 1 : -1
  return { hover, shown, previewing, hotIndex, pop, shine, handlers, setSlot }
}

function RatingNumber({ shown, previewing }: { shown: number; previewing: boolean }) {
  return (
    <span data-testid="rating-number" aria-hidden="true" className={cn("numeric inline-block min-w-[3ch] text-xs font-semibold", shown === 0 && "invisible", previewing && "text-brass-text")}>
      {display(shown)}
    </span>
  )
}

function ShineSweep({ run }: { run: number }) {
  if (run === 0) return null
  return (
    <span className="pointer-events-none absolute -inset-x-1 inset-y-0 overflow-hidden" aria-hidden="true">
      <motion.span
        key={run}
        data-rating-fx="shine"
        className="absolute inset-y-0 w-2/5 mix-blend-overlay"
        style={{ background: "linear-gradient(100deg, transparent 5%, rgb(255 255 255 / 0.8), transparent)" }}
        initial={{ x: "-110%" }}
        animate={{ x: "300%" }}
        transition={{ duration: 0.6, ease: "easeInOut" }}
      />
    </span>
  )
}

function EditableStars({ value, size, onChange, onClear, className, showNumber }: Omit<RatingStarsProps, "onChange"> & { size: number; onChange: (value: number) => void; showNumber: boolean }) {
  const uid = useId().replace(/:/g, "")
  const fx = useMotionAllowed()
  const current = value ?? 0
  const { hover, shown, previewing, hotIndex, pop, shine, handlers, setSlot } = useRatingEditor(current, onChange)
  return (
    <span data-rating-root className={cn("inline-flex items-center gap-1.5", className)}>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Rating"
        aria-valuemin={0}
        aria-valuemax={MAX_RATING}
        aria-valuenow={current}
        aria-valuetext={ratingText(value)}
        aria-orientation="horizontal"
        data-step={RATING_STEP}
        data-preview={previewing ? hover : undefined}
        {...handlers}
        className="inline-flex cursor-pointer touch-manipulation items-center py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring touch:py-3"
      >
        <span className="relative inline-flex gap-0.5">
          {Array.from({ length: MAX_RATING }, (_, i) => (
            <StarSlot
              key={i}
              index={i}
              size={size}
              tone={starTones(i, current, hover)}
              hot={fx && i === hotIndex}
              hovering={hover !== null}
              lit={i < Math.ceil(shown)}
              pop={fx && pop.index === i ? pop.count : 0}
              fx={fx}
              setRef={setSlot(i)}
              clipId={`${uid}-${i}`}
            />
          ))}
          {fx && <ShineSweep run={shine} />}
        </span>
      </div>
      {showNumber && <RatingNumber shown={shown} previewing={previewing} />}
      {onClear && (
        <Button type="button" variant="ghost" size="xs" aria-label="Clear rating" onClick={onClear} className={cn(current === 0 && "invisible")}>
          Clear
        </Button>
      )}
    </span>
  )
}

/**
 * Angular five-point stars with half steps. Read-only (a static picture) by default; interactive when `onChange` is given:
 * each star's left half is x.5 and its right half x.0, a click sets exactly the value under the pointer, hovering previews
 * it live, and `onClear` adds an explicit Clear button (a star click never clears).
 */
export function RatingStars({ value, size = 16, onChange, onClear, className, showNumber = false }: RatingStarsProps) {
  if (!onChange) return <ReadOnlyStars value={value} size={size} className={className} showNumber={showNumber} />
  return <EditableStars value={value} size={size} onChange={onChange} onClear={onClear} className={className} showNumber={showNumber} />
}
