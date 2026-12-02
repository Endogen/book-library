"use client"

import type { CSSProperties, ReactNode } from "react"
import { alignFor } from "../engine/typography"
import { cn } from "@/lib/utils"

interface FaceProps {
  width: number
  height: number
  side: "left" | "right"
  className?: string
  children?: ReactNode
  /** Margins around the content for text-like pages. */
  pad?: { x: number; y: number } | null
  /** Printed folio at the foot of the page. */
  folio?: number | null
}

/** One sheet of paper with grain, a gutter shadow towards the spine and an optional folio. */
export function PageFace({ width, height, side, className, children, pad, folio }: FaceProps) {
  return (
    <div className={cn("rd-paper relative overflow-hidden", className)} style={{ width, height, ...alignFor(width) } as CSSProperties}>
      <div className="absolute inset-0" style={pad ? { padding: `${pad.y}px ${pad.x}px` } : undefined}>
        {children}
      </div>
      {folio !== null && folio !== undefined && (
        <span
          aria-hidden="true"
          className="numeric pointer-events-none absolute inset-x-0 text-center text-[0.6875rem] tracking-[0.14em]"
          style={{ bottom: Math.max(8, (pad?.y ?? 24) * 0.42), color: "var(--rd-muted)" }}
        >
          {folio}
        </span>
      )}
      <div className={cn("pointer-events-none absolute inset-0", side === "left" ? "rd-gutter-left" : "rd-gutter-right")} />
    </div>
  )
}

/** The inside of a cover board: a tinted endpaper with a hairline frame and a small lozenge. */
export function Endpaper({ width, height, side, tint }: { width: number; height: number; side: "left" | "right"; tint: string }) {
  return (
    <div className="rd-paper relative overflow-hidden" style={{ width, height, backgroundColor: `color-mix(in oklab, ${tint} 22%, var(--rd-page))` }}>
      <div className="absolute inset-[7%] border" style={{ borderColor: `color-mix(in oklab, ${tint} 55%, transparent)` }} />
      <div className="absolute inset-[8.4%] border" style={{ borderColor: `color-mix(in oklab, ${tint} 30%, transparent)` }} />
      <div
        className="absolute top-1/2 left-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rotate-45 border"
        style={{ borderColor: `color-mix(in oklab, ${tint} 60%, transparent)` }}
      />
      <div className={cn("pointer-events-none absolute inset-0", side === "left" ? "rd-gutter-left" : "rd-gutter-right")} />
    </div>
  )
}

/** The reverse of a sheet in single-page mode, and the page past the last one. */
export function BlankPaper({ width, height, side }: { width: number; height: number; side: "left" | "right" }) {
  return <PageFace width={width} height={height} side={side} />
}
