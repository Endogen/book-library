"use client"

import { useMemo } from "react"
import { Skeleton } from "@/components/ui/skeleton"
import { remoteCover, NO_COVER } from "@/features/book-form/cover"
import { EMPTY_VALUES, type BookFormValues } from "@/features/book-form/model"
import { AddBookForm } from "../add-book-form"
import type { Book } from "@/lib/api/schemas/book"
import { COMPARE_FIELDS, providerLabel, toFormValues, type Choice } from "./candidates"
import type { CandidateSession } from "./use-candidate-session"

/** Which provider supplied each pre-filled form field (shown as badges until the owner edits it). */
export function provenanceOf(choice: Choice, names: Record<string, string>): Partial<Record<keyof BookFormValues, string>> {
  const out: Partial<Record<keyof BookFormValues, string>> = {}
  for (const { key } of COMPARE_FIELDS) {
    if (key === "cover_url") continue
    const provider = choice[key]
    if (provider) out[key] = providerLabel(provider, names)
  }
  return out
}

interface ReviewStepProps {
  code: string
  session: CandidateSession
  /** Saving a second copy of an owned book: barcodes are unique, so it is left blank. */
  duplicate: boolean
  onSaved: (book: Book) => void
  onCancel: () => void
}

/** Review form pre-filled from the chosen candidate fields (or just the barcode when nothing matched). */
export function ReviewStep({ code, session, duplicate, onSaved, onCancel }: ReviewStepProps) {
  const { resolved, coverUrl, choice, names, isLoading, entries } = session
  const values = useMemo<BookFormValues>(() => {
    const filled = entries.length > 0 ? toFormValues(resolved, duplicate ? null : code) : { ...EMPTY_VALUES, barcode: duplicate ? "" : code }
    return { ...EMPTY_VALUES, ...filled }
  }, [resolved, code, duplicate, entries.length])
  if (isLoading) return <Skeleton className="h-96 w-full" />
  const coverProvider = choice.cover_url
  return (
    <AddBookForm
      initialValues={values}
      initialCover={coverUrl ? remoteCover(coverUrl, coverProvider) : NO_COVER}
      provenance={provenanceOf(choice, names)}
      metadataSource={choice.title ?? coverProvider ?? Object.values(choice)[0] ?? null}
      onSaved={onSaved}
      onCancel={onCancel}
    />
  )
}
