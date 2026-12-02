"use client"

import { useQuery } from "@tanstack/react-query"
import { ArrowRight, CircleAlert, PenLine, RefreshCw, SearchX } from "lucide-react"
import { useState } from "react"
import { GeneratedCover } from "@/components/codex/GeneratedCover"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { isApiError } from "@/lib/api/errors"
import { qk } from "@/lib/api/keys"
import { lookupApi } from "@/lib/api/resources"
import { useProviders } from "@/lib/api/hooks"
import { cn } from "@/lib/utils"
import { providerLabel } from "../barcode/candidates"
import { STRENGTH_LABEL, providerOutcomes, rankMatches, strengthOf, type Match } from "./matches"

interface MatchStepProps {
  title: string
  author: string
  onPick: (match: Match) => void
  onManual: () => void
  onEdit: () => void
}

function Cover({ match }: { match: Match }) {
  const [failed, setFailed] = useState(false)
  const url = match.candidate.cover_url
  return (
    <div className="relative aspect-[2/3] w-16 shrink-0 overflow-hidden border border-rule-strong bg-muted sm:w-20">
      {url && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote provider cover thumbnail
        <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} className="size-full object-cover" />
      ) : (
        <GeneratedCover book={{ title: match.candidate.title, authors: match.candidate.authors, spine_color: null }} />
      )}
    </div>
  )
}

function MatchCard({ match, names, onPick, best }: { match: Match; names: Record<string, string>; onPick: (m: Match) => void; best: boolean }) {
  const c = match.candidate
  const strength = strengthOf(match.confidence)
  const facts = [c.publisher, c.published_date?.slice(0, 4), c.page_count ? `${c.page_count} pages` : null].filter(Boolean).join(" · ")
  return (
    <li>
      <button
        type="button"
        onClick={() => onPick(match)}
        data-testid="match-card"
        className={cn("flex w-full items-start gap-4 border bg-card p-3 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring sm:p-4", best ? "border-brass" : "border-border")}
      >
        <Cover match={match} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span
              className={cn("border px-1.5 py-0.5 text-xs", strength === "strong" ? "border-forest/50 bg-forest/10" : strength === "likely" ? "border-brass/50 bg-brass/10" : "border-border bg-muted text-muted-foreground")}
            >
              {STRENGTH_LABEL[strength]} · {Math.round(match.confidence * 100)}%
            </span>
          </span>
          <span className="mt-1.5 block font-display text-lg leading-tight font-medium">{c.title}</span>
          {c.authors.length > 0 && <span className="mt-0.5 block text-sm">{c.authors.join(", ")}</span>}
          {facts && <span className="mt-1 block text-xs text-muted-foreground">{facts}</span>}
          <span className="mt-2 block text-xs text-muted-foreground">
            {c.barcode ? <span className="font-mono">{c.barcode} · </span> : null}
            {match.providers.map((p) => providerLabel(p, names)).join(", ")}
          </span>
        </span>
        <ArrowRight className="mt-1 hidden size-5 shrink-0 text-brass-text sm:block" aria-hidden="true" />
      </button>
    </li>
  )
}

function Calm({ failed, empty, names }: { failed: { provider: string; error: string }[]; empty: string[]; names: Record<string, string> }) {
  if (failed.length === 0 && empty.length === 0) return null
  return (
    <ul className="space-y-1 text-xs text-muted-foreground">
      {failed.map((f) => (
        <li key={f.provider} className="flex items-start gap-1.5">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {providerLabel(f.provider, names)} could not answer: {f.error}
        </li>
      ))}
      {empty.length > 0 && <li>No match from {empty.map((p) => providerLabel(p, names)).join(", ")}.</li>}
    </ul>
  )
}

function NoneButtons({ onManual, onEdit }: { onManual: () => void; onEdit: () => void }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Button type="button" variant="outline" className="min-h-11" onClick={onEdit}>
        <PenLine aria-hidden="true" /> Change the title or author
      </Button>
      <Button type="button" variant="secondary" className="min-h-11" onClick={onManual} data-testid="none-of-these">
        None of these, continue manually
      </Button>
    </div>
  )
}

/** Step three: ranked candidates for the title and author, with covers and how sure the match is. */
export function MatchStep({ title, author, onPick, onManual, onEdit }: MatchStepProps) {
  const providers = useProviders()
  const query = useQuery({ queryKey: qk.lookup.text(title, author, "default"), queryFn: () => lookupApi.text(title, author), staleTime: 5 * 60_000, retry: false })
  const names = Object.fromEntries((providers.data ?? []).map((p) => [p.key, p.name]))

  if (query.isPending)
    return (
      <div role="status" aria-live="polite" className="space-y-3">
        <span className="sr-only">Searching for {title}</span>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-32 w-full" />
        ))}
      </div>
    )
  if (query.isError)
    return (
      <div role="alert" className="space-y-4 border border-destructive/40 bg-destructive/5 p-5">
        <p className="font-display text-lg">{isApiError(query.error) && query.error.status === 401 ? "Your session has ended" : "The search did not work"}</p>
        <p className="text-sm text-muted-foreground">{isApiError(query.error) ? query.error.message : "Could not search for this title."}</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void query.refetch()}>
            <RefreshCw aria-hidden="true" /> Try again
          </Button>
          <Button variant="outline" onClick={onManual}>
            Continue manually
          </Button>
        </div>
      </div>
    )

  const matches = rankMatches(query.data.results)
  const outcomes = providerOutcomes(query.data.results)
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Looking for <strong className="font-medium text-foreground">{title}</strong>
        {author ? <> by {author}</> : null}.
      </p>
      {matches.length === 0 ? (
        <div className="flex flex-col items-start gap-4 border border-border bg-card p-6">
          <SearchX className="size-9 text-brass-text" strokeWidth={1.25} aria-hidden="true" />
          <div>
            <p className="font-display text-xl">Nothing matched that title</p>
            <p className="mt-1 text-sm text-muted-foreground">Check the spelling, drop the subtitle, or catalogue it by hand. The photo can still be its cover.</p>
          </div>
        </div>
      ) : (
        <ol className="space-y-3" aria-label="Possible matches">
          {matches.map((m, i) => (
            <MatchCard key={m.key} match={m} names={names} onPick={onPick} best={i === 0} />
          ))}
        </ol>
      )}
      <Calm {...outcomes} names={names} />
      <NoneButtons onManual={onManual} onEdit={onEdit} />
    </div>
  )
}
