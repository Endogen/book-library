"use client"

import { useState } from "react"
import { GeneratedCover } from "@/components/codex/GeneratedCover"
import { cn } from "@/lib/utils"

/** A provider's cover (remote URL) before it is downloaded, or the typographic cover when there is none or it fails. */
export function CoverThumb({ src, title, authors, className }: { src: string | null; title: string; authors: string[]; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <div className={cn("relative aspect-[2/3] shrink-0 overflow-hidden border border-rule-strong bg-muted shadow-paper", className)}>
      {src && failed !== src ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote provider cover, not yet in the image store
        <img src={src} alt="" className="size-full object-cover" loading="lazy" onError={() => setFailed(src)} />
      ) : (
        <GeneratedCover book={{ title, authors, spine_color: null }} />
      )}
    </div>
  )
}
