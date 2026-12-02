"use client"

import { useInView, useReducedMotion } from "motion/react"
import { useEffect, useRef, useState } from "react"

export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3)

/** Value of a count-up `elapsed` ms into a `duration` ms animation. */
export function countAt(target: number, elapsed: number, duration: number, decimals = 0): number {
  const factor = Math.pow(10, decimals)
  return Math.round(target * easeOutCubic(duration <= 0 ? 1 : elapsed / duration) * factor) / factor
}

interface CountUpProps {
  value: number
  decimals?: number
  duration?: number
  format?: (n: number) => string
  className?: string
}

/** A number that counts up once when it scrolls into view. Reduced motion (and no-JS) show the final value. */
export function CountUp({ value, decimals = 0, duration = 900, format, className }: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true, margin: "0px 0px -10% 0px" })
  const reduced = useReducedMotion()
  const [shown, setShown] = useState<number | null>(null)
  useEffect(() => {
    if (!inView || reduced) return
    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      const elapsed = now - start
      setShown(countAt(value, elapsed, duration, decimals))
      if (elapsed < duration) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [inView, reduced, value, duration, decimals])
  const current = shown ?? value
  const fmt = format ?? ((n: number) => n.toFixed(decimals))
  return (
    <span ref={ref} className={className} aria-label={fmt(value)}>
      <span aria-hidden="true">{fmt(current)}</span>
    </span>
  )
}
