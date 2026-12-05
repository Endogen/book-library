"use client"

import { useQuery } from "@tanstack/react-query"
import { BookX, Camera, Keyboard, PenLine, Search } from "lucide-react"
import { useEffect, useId, useState, type FormEvent } from "react"
import { CameraBarcode, IsbnInput } from "@/features/add"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { isApiError } from "@/lib/api/errors"
import { qk } from "@/lib/api/keys"
import { lookupApi } from "@/lib/api/resources"
import type { BarcodeLookup, BookCandidate } from "@/lib/api/schemas"
import { formatIsbn13 } from "@/lib/isbn"
import { cn } from "@/lib/utils"
import { wishFromCandidate } from "@/lib/wish-input"
import { CoverThumb } from "./cover-thumb"
import { useProviderName } from "./use-provider-name"
import type { WishDraft } from "./wish-details-step"

/** What the "by hand" tab starts with when another tab hands over (a code nobody knows, a title search with no hit). */
export interface ManualSeed {
  title?: string
  authors?: string
  isbn?: string
}

export function draftOf(candidate: BookCandidate, providerName: (key: string) => string | null): WishDraft {
  return { input: wishFromCandidate(candidate), source: providerName(candidate.provider) }
}

const prefersCamera = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches

function MethodSwitch({ method, onMethod }: { method: "camera" | "type"; onMethod: (m: "camera" | "type") => void }) {
  const options = [
    { id: "camera" as const, label: "Camera", icon: Camera },
    { id: "type" as const, label: "Type or paste", icon: Keyboard },
  ]
  return (
    <div role="group" aria-label="How to enter the ISBN" className="grid grid-cols-2 border border-input bg-muted p-0.5">
      {options.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={method === id}
          onClick={() => onMethod(id)}
          className={cn(
            "relative flex min-h-10 items-center justify-center gap-2 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11",
            method === id && "text-foreground after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:bg-brass",
          )}
        >
          <Icon className="size-4" aria-hidden="true" /> {label}
        </button>
      ))}
    </div>
  )
}

const firstCandidate = (data: BarcodeLookup | undefined): BookCandidate | null => (data ? (data.merged ?? data.results.find((r) => r.candidate)?.candidate ?? null) : null)

function LookupSkeleton({ code }: { code: string }) {
  return (
    <div role="status" className="flex gap-4">
      <span className="sr-only">Looking up {formatIsbn13(code)}</span>
      <Skeleton className="aspect-[2/3] w-20" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-6 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    </div>
  )
}

function noMatchReason(failed: boolean, error: unknown): string {
  if (isApiError(error)) return error.message
  return failed ? "A provider could not be reached. Try again, or write it down: the ISBN is kept." : "Write it down instead: the ISBN is kept."
}

function NoMatch({ code, failed, error, onManual, onAgain }: { code: string; failed: boolean; error: unknown; onManual: () => void; onAgain: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3" data-testid="wish-no-match">
      <BookX className="size-8 text-brass-text" strokeWidth={1.25} aria-hidden="true" />
      <div>
        <p className="font-display text-lg">{failed ? `No answer yet for ${formatIsbn13(code)}` : `No provider knows ${formatIsbn13(code)}`}</p>
        <p className="mt-1 text-sm text-muted-foreground">{noMatchReason(failed, error)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={onManual}>
          <PenLine aria-hidden="true" /> Enter it by hand
        </Button>
        <Button variant="outline" onClick={onAgain}>
          Another ISBN
        </Button>
      </div>
    </div>
  )
}

/** One ISBN looked up at the default provider (falling back through the others, like the add wizard). */
function IsbnLookup({ code, onFound, onManual, onAgain }: { code: string; onFound: (draft: WishDraft) => void; onManual: () => void; onAgain: () => void }) {
  const name = useProviderName()
  const lookup = useQuery({ queryKey: qk.lookup.barcode(code, "default"), queryFn: () => lookupApi.barcode(code), staleTime: 5 * 60_000, retry: false })
  const candidate = firstCandidate(lookup.data)
  const source = candidate ? name(candidate.provider) : null
  // A hit goes straight on to the details step: nothing to choose between for one ISBN.
  useEffect(() => {
    if (candidate) onFound({ input: { ...wishFromCandidate(candidate), barcode: code }, source })
  }, [candidate, code, source, onFound])
  if (lookup.isPending) return <LookupSkeleton code={code} />
  if (candidate) return null
  const failed = lookup.isError || !!lookup.data?.results.some((r) => !r.ok)
  return <NoMatch code={code} failed={failed} error={lookup.error} onManual={onManual} onAgain={onAgain} />
}

export function FindByIsbn({ onFound, onManual }: { onFound: (draft: WishDraft) => void; onManual: (seed: ManualSeed) => void }) {
  const [method, setMethod] = useState<"camera" | "type">(() => (prefersCamera() ? "camera" : "type"))
  const [code, setCode] = useState<string | null>(null)
  if (code) return <IsbnLookup code={code} onFound={onFound} onManual={() => onManual({ isbn: code })} onAgain={() => setCode(null)} />
  return (
    <div className="space-y-4">
      <MethodSwitch method={method} onMethod={setMethod} />
      {method === "camera" ? <CameraBarcode onCode={setCode} onType={() => setMethod("type")} /> : <IsbnInput onSubmit={setCode} autoFocus />}
    </div>
  )
}

/** Candidates of every provider, best match first, one per title + author + provider. */
function ranked(groups: { candidates: BookCandidate[] }[]): BookCandidate[] {
  const seen = new Set<string>()
  return groups
    .flatMap((g) => g.candidates)
    .sort((a, b) => b.confidence - a.confidence)
    .filter((c) => {
      const key = `${c.provider}|${c.title.toLowerCase()}|${(c.authors[0] ?? "").toLowerCase()}`
      return seen.has(key) ? false : (seen.add(key), true)
    })
    .slice(0, 8)
}

function SearchResults({ query, onFound, onManual }: { query: { title: string; author: string }; onFound: (draft: WishDraft) => void; onManual: () => void }) {
  const name = useProviderName()
  const search = useQuery({ queryKey: qk.lookup.text(query.title, query.author, "all"), queryFn: () => lookupApi.text(query.title, query.author, "all"), staleTime: 5 * 60_000, retry: false })
  if (search.isPending)
    return (
      <div role="status" className="space-y-2">
        <span className="sr-only">Searching</span>
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    )
  const candidates = ranked(search.data?.results ?? [])
  if (candidates.length === 0)
    return (
      <div className="space-y-3 text-sm" data-testid="wish-search-empty">
        <p>{isApiError(search.error) ? search.error.message : "No provider found a book by that title."}</p>
        <Button variant="outline" onClick={onManual}>
          <PenLine aria-hidden="true" /> Write it down instead
        </Button>
      </div>
    )
  return (
    <ul className="divide-y divide-border border-y border-border" aria-label="Search results">
      {candidates.map((c) => (
        <li key={`${c.provider}-${c.title}-${c.barcode ?? ""}`}>
          <button type="button" onClick={() => onFound(draftOf(c, name))} className="flex w-full items-center gap-3 px-1 py-2.5 text-left outline-none hover:bg-accent focus-visible:bg-accent">
            <CoverThumb src={c.cover_url} title={c.title} authors={c.authors} className="w-10" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-display text-base">{c.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{[c.authors.join(", "), c.publisher, c.published_date?.slice(0, 4)].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">{name(c.provider)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

export function FindBySearch({ onFound, onManual }: { onFound: (draft: WishDraft) => void; onManual: (seed: ManualSeed) => void }) {
  const titleId = useId()
  const authorId = useId()
  const [title, setTitle] = useState("")
  const [author, setAuthor] = useState("")
  const [query, setQuery] = useState<{ title: string; author: string } | null>(null)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (title.trim()) setQuery({ title: title.trim(), author: author.trim() })
  }
  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_auto] sm:items-end">
        <div className="space-y-1.5">
          <label htmlFor={titleId} className="eyebrow block">
            Title
          </label>
          <Input id={titleId} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus autoComplete="off" enterKeyHint="search" />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={authorId} className="eyebrow block">
            Author <span className="font-normal normal-case tracking-normal">(helps)</span>
          </label>
          <Input id={authorId} value={author} onChange={(e) => setAuthor(e.target.value)} autoComplete="off" enterKeyHint="search" />
        </div>
        <Button type="submit" disabled={!title.trim()}>
          <Search aria-hidden="true" /> Search
        </Button>
      </form>
      {query && <SearchResults query={query} onFound={onFound} onManual={() => onManual({ title: query.title, authors: query.author })} />}
    </div>
  )
}
