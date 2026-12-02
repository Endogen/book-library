"use client"

import { useState } from "react"
import { GeneratedCover } from "@/components/codex/GeneratedCover"
import { PaperCard } from "@/components/codex/PaperCard"
import { cn } from "@/lib/utils"
import { providerLabel, type Choice, type Resolved } from "./candidates"

const text = (v: string | number | string[] | undefined) => (Array.isArray(v) ? v.join(", ") : v === undefined ? "" : String(v))

interface PreviewProps {
  resolved: Resolved
  coverUrl: string | null
  choice: Choice
  names: Record<string, string>
  barcode: string | null
  className?: string
  /** Replaces the cover (e.g. a captured photo). */
  coverOverride?: string | null
}

function factsOf(resolved: Resolved): string[] {
  const pages = resolved.page_count ? `${resolved.page_count} pages` : ""
  return [text(resolved.publisher), text(resolved.published_date), pages, text(resolved.language).toUpperCase()].filter(Boolean)
}

function PreviewCover({ src, title, authors }: { src: string | null; title: string; authors: string[] }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const showImage = !!src && failedUrl !== src
  return (
    <div className="relative aspect-[2/3] w-24 shrink-0 overflow-hidden border border-rule-strong bg-muted shadow-paper sm:w-28">
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote provider cover or local photo
        <img src={src} alt={`Cover of ${title}`} className="size-full object-cover" onError={() => setFailedUrl(src)} />
      ) : (
        <GeneratedCover book={{ title, authors, spine_color: null }} />
      )}
    </div>
  )
}

/** The book as it will be saved: cover beside the headline facts, with the providers that supplied them. */
export function CandidatePreview({ resolved, coverUrl, choice, names, barcode, className, coverOverride }: PreviewProps) {
  const src = coverOverride ?? coverUrl
  const title = text(resolved.title) || "Untitled"
  const authors = Array.isArray(resolved.authors) ? resolved.authors : []
  const facts = factsOf(resolved)
  const sources = [...new Set(Object.values(choice))].map((p) => providerLabel(p, names))
  return (
    <PaperCard padding="md" corners={["tr"]} className={cn(className)}>
      <div className="flex gap-4">
        <PreviewCover src={src} title={title} authors={authors} />
        <div className="min-w-0 flex-1">
          <p className="eyebrow mb-1">Will be saved as</p>
          <h2 className="font-display text-xl leading-tight font-medium" data-testid="preview-title">
            {title}
          </h2>
          {text(resolved.subtitle) && <p className="mt-0.5 text-sm text-muted-foreground">{text(resolved.subtitle)}</p>}
          {authors.length > 0 && <p className="mt-1 text-sm">{authors.join(", ")}</p>}
          {facts.length > 0 && <p className="mt-2 text-xs text-muted-foreground">{facts.join(" · ")}</p>}
          {barcode && <p className="mt-2 font-mono text-xs tracking-wider text-muted-foreground">{barcode}</p>}
        </div>
      </div>
      {sources.length > 0 && <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">Data from {sources.join(", ")}.</p>}
    </PaperCard>
  )
}
