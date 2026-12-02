"use client"

import { useId, type KeyboardEvent, type PointerEvent } from "react"
import { cn } from "@/lib/utils"

const STAR_POINTS = "12,1.5 14.9,8.6 22.5,9.1 16.6,14 18.5,21.5 12,17.4 5.5,21.5 7.4,14 1.5,9.1 9.1,8.6"
const MAX = 5

function fillFor(index: number, value: number): number {
  return Math.max(0, Math.min(1, value - index))
}

function Star({ fill, size, clipId }: { fill: number; size: number; clipId: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="0" width={24 * fill} height="24" />
        </clipPath>
      </defs>
      <polygon points={STAR_POINTS} fill="none" stroke="var(--rule-strong)" strokeWidth="1.2" strokeLinejoin="miter" />
      {fill > 0 && (
        <polygon
          points={STAR_POINTS}
          clipPath={`url(#${clipId})`}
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
  className?: string
  /** Show the numeric value next to the stars. */
  showNumber?: boolean
}

function nextValue(key: string, value: number): number | null {
  if (key === "ArrowRight" || key === "ArrowUp") return Math.min(MAX, value + 0.5)
  if (key === "ArrowLeft" || key === "ArrowDown") return Math.max(0, value - 0.5)
  if (key === "Home") return 0
  if (key === "End") return MAX
  return null
}

/** Angular five-point stars with half steps. Read-only by default; interactive when `onChange` is given. */
export function RatingStars({ value, size = 16, onChange, className, showNumber = false }: RatingStarsProps) {
  const uid = useId().replace(/:/g, "")
  const current = value ?? 0
  const label = value === null ? "Not rated" : `Rated ${value} out of ${MAX}`

  const onKey = (e: KeyboardEvent) => {
    const next = nextValue(e.key, current)
    if (next === null || !onChange) return
    e.preventDefault()
    onChange(next)
  }
  const onPointer = (e: PointerEvent<HTMLDivElement>) => {
    if (!onChange) return
    const rect = e.currentTarget.getBoundingClientRect()
    const raw = ((e.clientX - rect.left) / rect.width) * MAX
    onChange(Math.min(MAX, Math.max(0.5, Math.ceil(raw * 2) / 2)))
  }
  const stars = (
    <span className="inline-flex gap-0.5">
      {Array.from({ length: MAX }, (_, i) => (
        <Star key={i} fill={fillFor(i, current)} size={size} clipId={`${uid}-${i}`} />
      ))}
    </span>
  )
  const number = showNumber && value !== null ? <span className="numeric text-xs font-semibold">{value.toFixed(1)}</span> : null
  if (!onChange) {
    return (
      <span className={cn("inline-flex items-center gap-1.5", className)} role="img" aria-label={label}>
        {stars}
        {number}
      </span>
    )
  }
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Rating"
      aria-valuemin={0}
      aria-valuemax={MAX}
      aria-valuenow={current}
      aria-valuetext={label}
      onKeyDown={onKey}
      onPointerDown={onPointer}
      className={cn("inline-flex cursor-pointer items-center gap-1.5 py-2 touch:py-3", className)}
    >
      {stars}
      {number}
    </div>
  )
}
