"use client"

import { BookPlus, ImageOff, Search } from "lucide-react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useEffect, useId, useState } from "react"
import { BookCover } from "@/components/codex/BookCover"
import { PaperCard } from "@/components/codex/PaperCard"
import { buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { useBooks } from "@/lib/api/hooks"
import { emptyFilters } from "@/lib/filters/codec"
import { SHARED_PARAM, peekSharedImage } from "@/lib/shared-image"

/** The picture waiting for a choice, as a preview address; it stays stashed until the page chosen takes it. */
type Waiting = { state: "loading" } | { state: "ready"; url: string } | { state: "none" } | { state: "gone" }

function useWaitingPicture(shared: string | null): Waiting {
  const [peeked, setPeeked] = useState<{ url: string | null } | null>(null)
  const waits = shared === "1"
  useEffect(() => {
    if (!waits) return
    let url: string | null = null
    let live = true
    void peekSharedImage().then((file) => {
      if (!live) return
      url = file ? URL.createObjectURL(file) : null
      setPeeked({ url })
    })
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [waits])
  if (!waits) return { state: "none" }
  if (!peeked) return { state: "loading" }
  return peeked.url ? { state: "ready", url: peeked.url } : { state: "gone" }
}

const MISSING: Record<"none" | "gone", string> = {
  none: "That share carried no picture. Share a JPG, PNG or WebP image, or photograph the cover here.",
  gone: "The shared picture is not here any more (it was used already). Share it again, or photograph the cover here.",
}

function Missing({ reason }: { reason: "none" | "gone" }) {
  return (
    <PaperCard className="space-y-4">
      <p className="flex items-start gap-2 text-sm" data-testid="shared-missing">
        <ImageOff className="mt-0.5 size-4 shrink-0 text-brass-text" aria-hidden="true" /> {MISSING[reason]}
      </p>
      <Link href="/add/photo" className={buttonVariants({ variant: "outline" })}>
        Photograph a cover
      </Link>
    </PaperCard>
  )
}

/** "Use as the cover of a book I own": the collection searched as you type (the newest books before you type). */
function CoverTarget() {
  const inputId = useId()
  const [q, setQ] = useState("")
  const query = useDebouncedValue(q.trim(), 250)
  const { books, isPending } = useBooks({ ...emptyFilters(), q: query || undefined }, { pageSize: 6 })
  return (
    <section aria-labelledby={`${inputId}-heading`} className="space-y-3">
      <h2 id={`${inputId}-heading`} className="font-display text-lg font-medium">
        Use as the cover of a book I own
      </h2>
      <p className="text-sm text-muted-foreground">Pick the book: its edit page opens with this picture as the new cover, ready to straighten and crop. Nothing changes until you save.</p>
      <label htmlFor={inputId} className="sr-only">
        Find the book
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input id={inputId} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, author or ISBN" className="pl-9 touch:h-12" autoComplete="off" />
      </div>
      {isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : books.length === 0 ? (
        <p className="text-sm text-muted-foreground">No book in the library matches “{query}”.</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border" aria-label={query ? "Matching books" : "Recently added books"}>
          {books.map((book) => (
            <li key={book.id}>
              <Link
                href={`/books/${encodeURIComponent(book.id)}/edit?${SHARED_PARAM}=1`}
                aria-label={`Use as the cover of ${book.title}`}
                className="flex min-h-14 items-center gap-3 px-1 py-2 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <BookCover book={book} className="w-9 shrink-0" sizes="36px" elevation="none" alt="" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{book.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{book.authors.join(", ")}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * `/add/shared`: where a picture shared from another app lands (see `lib/shared-image.ts`). The owner says what it is for:
 * a new book (the photo flow reads the cover) or a new cover for a book already in the library (its edit page, with the
 * cover editor open). Owner only, like every add page.
 */
export function SharedChoice() {
  const waiting = useWaitingPicture(useSearchParams().get(SHARED_PARAM))
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <header className="space-y-2">
        <p className="eyebrow">Shared with Codex</p>
        <h1 className="font-display text-headline font-medium">What is this picture for?</h1>
      </header>
      {waiting.state === "loading" && <Skeleton className="h-72 w-full" />}
      {(waiting.state === "none" || waiting.state === "gone") && <Missing reason={waiting.state} />}
      {waiting.state === "ready" && (
        <div className="grid gap-6 sm:grid-cols-[11rem_1fr]">
          {/* eslint-disable-next-line @next/next/no-img-element -- a blob preview of the shared picture */}
          <img src={waiting.url} alt="The shared picture" className="mx-auto max-h-72 w-44 border border-rule-strong object-contain shadow-paper sm:w-full" data-testid="shared-preview" />
          <div className="min-w-0 space-y-8">
            <section className="space-y-3">
              <Link href={`/add/photo?${SHARED_PARAM}=1`} className={buttonVariants({ variant: "brass", size: "lg", className: "min-h-12 w-full sm:w-auto" })}>
                <BookPlus aria-hidden="true" /> Add a book from this photo
              </Link>
              <p className="text-sm text-muted-foreground">The title and author are read from the cover in your browser; then pick the matching book and add it with this picture as its cover.</p>
            </section>
            <CoverTarget />
          </div>
        </div>
      )}
    </div>
  )
}
