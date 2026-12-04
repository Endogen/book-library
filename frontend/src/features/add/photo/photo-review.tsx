"use client"

import { useMemo, useState } from "react"
import { EMPTY_VALUES, NO_COVER, fileCover, remoteCover, type BookFormValues, type CoverChoice, type CoverState } from "@/features/book-form"
import { useProviders } from "@/lib/api/hooks"
import type { Book } from "@/lib/api/schemas/book"
import { AddBookForm } from "../add-book-form"
import { initialChoice, providerLabel, resolveChoice, toFormValues, type ProviderCandidate } from "../barcode/candidates"
import { provenanceOf } from "../barcode/review-step"
import type { Match } from "./matches"

export interface Photo {
  file: File
  url: string
}

interface PhotoReviewProps {
  /** The match the owner picked; null for "none of these" (the form starts from the OCR title and author). */
  match: Match | null
  title: string
  author: string
  photo: Photo | null
  onSaved: (book: Book) => void
  onCancel: () => void
}

/** Form values for a match, or for a title and author alone. */
export function valuesFor(match: Match | null, title: string, author: string): BookFormValues {
  if (!match) return { ...EMPTY_VALUES, title, authors: author ? [author] : [] }
  const entry: ProviderCandidate = { provider: match.candidate.provider, candidate: match.candidate }
  const resolved = resolveChoice([entry], initialChoice([entry], entry.provider, match.candidate))
  return { ...EMPTY_VALUES, ...toFormValues(resolved, match.candidate.barcode ?? null) }
}

export function useCoverOptions(match: Match | null, photo: Photo | null, providerName: string): { initial: CoverState; choices: CoverChoice[] } {
  // The cover objects are created once per match and photo; only the labels follow the provider names. The photo's
  // object URL is the flow's (it revokes it), so the cover borrows it instead of minting one nobody would free.
  const covers = useMemo(() => {
    const url = match?.candidate.cover_url ?? null
    return { provider: url ? remoteCover(url, match?.candidate.provider) : null, own: photo ? fileCover(photo.file, photo.file.name, photo.url) : null }
  }, [match, photo])
  return useMemo(() => {
    const options: CoverChoice[] = []
    if (covers.provider) options.push({ label: `${providerName} cover`, cover: covers.provider })
    if (covers.own) options.push({ label: "Your photo", cover: covers.own })
    return { initial: options[0]?.cover ?? NO_COVER, choices: options.length > 1 ? options : [] }
  }, [covers, providerName])
}

/** Review: the shared form, filled from the match, with the photo and the provider's picture as cover options. */
export function PhotoReview({ match, title, author, photo, onSaved, onCancel }: PhotoReviewProps) {
  const providers = useProviders()
  const names = useMemo(() => Object.fromEntries((providers.data ?? []).map((p) => [p.key, p.name])), [providers.data])
  const [values] = useState(() => valuesFor(match, title, author))
  const providerName = match ? providerLabel(match.candidate.provider, names) : ""
  const { initial, choices } = useCoverOptions(match, photo, providerName)
  const provenance = useMemo(() => {
    if (!match) return {}
    const entry: ProviderCandidate = { provider: match.candidate.provider, candidate: match.candidate }
    return provenanceOf(initialChoice([entry], entry.provider, match.candidate), names)
  }, [match, names])

  return (
    <AddBookForm
      initialValues={values}
      initialCover={initial}
      coverChoices={choices}
      provenance={provenance}
      metadataSource={match?.candidate.provider ?? null}
      onSaved={onSaved}
      onCancel={onCancel}
    />
  )
}
