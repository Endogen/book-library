"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import { BookForm } from "@/features/book-form/book-form"
import type { CoverState } from "@/features/book-form/cover"
import type { CoverChoice } from "@/features/book-form/cover-field"
import { createBookFromForm } from "@/features/book-form/save"
import type { BookFormValues } from "@/features/book-form/model"
import { useSettings } from "@/lib/api/hooks"
import type { Book } from "@/lib/api/schemas/book"
import { pluralize } from "@/lib/format"

interface AddBookFormProps {
  initialValues: BookFormValues
  initialCover: CoverState
  coverChoices?: CoverChoice[]
  provenance?: Partial<Record<keyof BookFormValues, string>>
  metadataSource?: string | null
  draftKey?: string
  onSaved: (book: Book) => void
  onCancel: () => void
  onLookupBarcode?: (code: string) => void
}

function describeProgress(step: string, detail?: { fraction?: number | null; name?: string }): string {
  const pct = detail?.fraction != null ? ` ${Math.round(detail.fraction * 100)}%` : ""
  if (step === "cover") return `Uploading the cover${pct}`
  if (step === "files") return `Attaching ${detail?.name ?? "a file"}${pct}`
  return "Saving the book"
}

/** The BookForm wired to "create a book": cover route, digital copies, toast, hand-off to the success step. */
export function AddBookForm({ initialValues, initialCover, coverChoices, provenance, metadataSource, draftKey, onSaved, onCancel, onLookupBarcode }: AddBookFormProps) {
  const qc = useQueryClient()
  const settings = useSettings()
  const [saving, setSaving] = useState<string | null>(null)
  const currency = settings.data?.currency
  const values = initialValues.buy_currency || !currency ? initialValues : { ...initialValues, buy_currency: currency }

  return (
    <BookForm
      mode="create"
      initialValues={values}
      initialCover={initialCover}
      coverChoices={coverChoices}
      provenance={provenance}
      draftKey={draftKey}
      defaultOpen={["general", "cover"]}
      saving={saving}
      onCancel={onCancel}
      onLookupBarcode={onLookupBarcode}
      onSubmit={async ({ values: v, cover, files }) => {
        try {
          const result = await createBookFromForm(qc, v, cover, files, { metadataSource, progress: (step, detail) => setSaving(describeProgress(step, detail)) })
          if (result.fileFailures.length > 0) toast.warning(`${pluralize(result.fileFailures.length, "file")} could not be attached: ${result.fileFailures.join(", ")}. Add them from the edit page.`)
          if (result.coverMissing) toast.warning("The book was saved, but its cover could not be downloaded. Upload one from the edit page.")
          toast.success(`Added "${result.book.title}" to your library`)
          onSaved(result.book)
        } finally {
          setSaving(null)
        }
      }}
    />
  )
}
