"use client"

import { useCallback, useId, useState } from "react"
import { cn } from "@/lib/utils"

/** Text clamped to a few lines with a "Read more" toggle that only appears when the text is actually cut. */
export function ExpandableText({ text, lines = 4, className }: { text: string; lines?: number; className?: string }) {
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  const id = useId()
  const measure = useCallback((el: HTMLParagraphElement | null) => {
    if (!el) return
    const check = () => setCut((was) => was || el.scrollHeight > el.clientHeight + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div className={className}>
      <p id={id} ref={measure} className="text-sm leading-relaxed text-muted-foreground" style={open ? undefined : { display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
        {text}
      </p>
      {(cut || open) && (
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className={cn("mt-1.5 min-h-8 text-xs font-semibold tracking-wide text-brass-text uppercase underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring/70 outline-none")}>
          {open ? "Show less" : "Read more"}
        </button>
      )}
    </div>
  )
}
