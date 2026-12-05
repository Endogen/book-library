"use client"

import { ArrowLeft, BookCheck, Bookmark } from "lucide-react"
import { useState, type FormEvent, type ReactNode } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { isApiError } from "@/lib/api/errors"
import type { WishInput, WishMatch } from "@/lib/api/schemas"
import { useAddWish, useWishMatches } from "@/lib/api/wishlist-hooks"
import { formatIsbn13 } from "@/lib/isbn"
import { CoverThumb } from "./cover-thumb"
import { termsFields, termsOf } from "./model"
import { WishTermsFields } from "./wish-fields"

export interface WishDraft {
  input: WishInput
  /** Where the details came from ("Open Library"), shown under the preview. */
  source: string | null
}

function Notice({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div role="note" className="flex gap-3 border-l-2 border-warning bg-warning/10 py-2.5 pr-3 pl-3 text-sm" data-testid="wish-duplicate">
      <span className="mt-0.5 text-warning">{icon}</span>
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        <div className="mt-0.5 text-muted-foreground">{children}</div>
      </div>
    </div>
  )
}

const sameEdition = (matches: WishMatch[]) => matches.find((m) => m.match === "barcode") ?? null

/** What the server will refuse (same barcode owned or wished) blocks; a same-title match only warns (maybe another edition). */
function Duplicates({ owned, wished }: { owned: WishMatch[]; wished: WishMatch[] }) {
  const ownedEdition = sameEdition(owned)
  const wishedEdition = sameEdition(wished)
  if (ownedEdition)
    return (
      <Notice icon={<BookCheck className="size-4" aria-hidden="true" />} title="You already own this edition">
        <a href={`/books/${ownedEdition.id}`} className="underline underline-offset-4">
          Open it in your collection
        </a>
      </Notice>
    )
  if (wishedEdition)
    return (
      <Notice icon={<Bookmark className="size-4" aria-hidden="true" />} title="It is on your wishlist already">
        Change its priority or price from the list.
      </Notice>
    )
  if (owned.length > 0)
    return (
      <Notice icon={<BookCheck className="size-4" aria-hidden="true" />} title="You own a book with this title">
        <a href={`/books/${owned[0].id}`} className="underline underline-offset-4">
          {owned[0].title}
        </a>
        . Add it anyway if you want another edition.
      </Notice>
    )
  if (wished.length > 0)
    return (
      <Notice icon={<Bookmark className="size-4" aria-hidden="true" />} title="A book with this title is on your wishlist">
        Add it anyway if this is a different edition.
      </Notice>
    )
  return null
}

function factsOf(input: WishInput): string {
  const pages = input.page_count ? `${input.page_count} pages` : null
  return [input.publisher, input.published_date?.slice(0, 4), pages].filter(Boolean).join(" · ")
}

function Preview({ draft }: { draft: WishDraft }) {
  const { input } = draft
  const authors = input.authors ?? []
  const facts = factsOf(input)
  return (
    <div className="flex gap-4">
      <CoverThumb src={input.cover_url ?? null} title={input.title} authors={authors} className="w-20" />
      <div className="min-w-0">
        <p className="font-display text-xl leading-tight font-medium" data-testid="wish-preview-title">
          {input.title}
        </p>
        {input.subtitle && <p className="mt-0.5 text-sm text-muted-foreground">{input.subtitle}</p>}
        {authors.length > 0 && <p className="mt-1 text-sm">{authors.join(", ")}</p>}
        {facts && <p className="mt-2 text-xs text-muted-foreground">{facts}</p>}
        {input.barcode && <p className="mt-1 font-mono text-xs tracking-wider text-muted-foreground">{formatIsbn13(input.barcode)}</p>}
        {draft.source && <p className="mt-2 text-xs text-muted-foreground">Details from {draft.source}</p>}
      </div>
    </div>
  )
}

/** Owned and wished copies; the same edition blocks (the server would refuse it). */
function useDuplicates(input: WishInput) {
  const matches = useWishMatches({ barcode: input.barcode, title: input.title, author: input.authors?.[0] })
  const owned = matches.data?.owned ?? []
  const wished = matches.data?.wished ?? []
  return { owned, wished, blocked: !!sameEdition(owned) || !!sameEdition(wished) }
}

function SaveError({ error }: { error: unknown }) {
  if (!error) return null
  return (
    <p role="alert" className="text-sm text-destructive">
      {isApiError(error) ? error.message : "That did not save. Try again."}
    </p>
  )
}

/** Second step of adding: the book as it will be saved, any duplicate, and the owner's priority, price and note. */
export function WishDetailsStep({ draft, siteCurrency, onBack, onDone }: { draft: WishDraft; siteCurrency: string; onBack: () => void; onDone: () => void }) {
  const add = useAddWish()
  const [terms, setTerms] = useState(() => termsOf(null, siteCurrency))
  const { owned, wished, blocked } = useDuplicates(draft.input)
  const fields = termsFields(terms)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!fields || blocked) return
    add.mutate({ ...draft.input, ...fields }, { onSuccess: (item) => (onDone(), toast.success(`Added “${item.title}” to your wishlist`)) })
  }

  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      <Preview draft={draft} />
      <Duplicates owned={owned} wished={wished} />
      <div className="border-t border-border pt-5">
        <WishTermsFields terms={terms} onChange={setTerms} targetError={fields === null ? "Type a price like 12.50, or leave it empty." : null} />
      </div>
      <SaveError error={add.error} />
      <DialogFooter className="sm:justify-between">
        <Button type="button" variant="ghost" onClick={onBack}>
          <ArrowLeft aria-hidden="true" /> Back
        </Button>
        <Button type="submit" variant="brass" disabled={add.isPending || blocked || !fields}>
          {add.isPending && <Spinner />} Add to wishlist
        </Button>
      </DialogFooter>
    </form>
  )
}
