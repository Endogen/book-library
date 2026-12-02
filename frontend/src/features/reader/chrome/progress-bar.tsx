"use client"

import type { CSSProperties } from "react"
import { cn } from "@/lib/utils"

interface ProgressBarProps {
  visible: boolean
  /** Zero-based page the reader is on. */
  page: number
  pageCount: number
  /** Layout still in progress: the total may grow. */
  settled: boolean
  onSeek: (page: number) => void
}

/** Auto-hiding foot bar: "page x of y" and a scrub slider. */
export function ProgressBar({ visible, page, pageCount, settled, onSeek }: ProgressBarProps) {
  const total = Math.max(1, pageCount)
  const shown = Math.min(page + 1, total)
  const pct = total <= 1 ? 100 : Math.round((page / (total - 1)) * 100)
  const label = `Page ${shown} of ${total}${settled ? "" : " so far"}`
  return (
    <footer
      className={cn(
        "rd-chrome safe-pb absolute inset-x-0 bottom-0 z-10 border-t border-[var(--rd-rule)] transition-[transform,opacity] duration-300 ease-[var(--ease-paper)]",
        visible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-full opacity-0 focus-within:pointer-events-auto focus-within:translate-y-0 focus-within:opacity-100",
      )}
    >
      <div className="mx-auto flex max-w-3xl items-center gap-4 px-4">
        <span className="numeric w-24 shrink-0 text-xs text-[var(--rd-muted)] sm:w-32">
          {shown} <span aria-hidden="true">/</span> {total}
          {settled ? "" : "…"}
        </span>
        <input
          type="range"
          min={1}
          max={total}
          step={1}
          value={shown}
          onChange={(e) => onSeek(Number(e.target.value) - 1)}
          aria-label="Reading progress"
          aria-valuetext={label}
          className="rd-scrub min-w-0 flex-1"
          style={{ "--rd-fill": `${pct}%` } as CSSProperties}
        />
        <span className="numeric w-10 shrink-0 text-right text-xs text-[var(--rd-muted)]">{pct}%</span>
      </div>
    </footer>
  )
}
