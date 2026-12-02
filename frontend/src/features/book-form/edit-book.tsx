"use client"

import { useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, BookX } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { EmptyState } from "@/components/codex/EmptyState"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useBook } from "@/lib/api/hooks"
import { isApiError } from "@/lib/api/errors"
import type { Book } from "@/lib/api/schemas/book"
import { BookForm } from "./book-form"
import { existingCover } from "./cover"
import { DangerZone } from "./danger-zone"
import { valuesFromBook } from "./model"
import { updateBookFromForm, type SaveProgress } from "./save"

function describe(step: Parameters<SaveProgress>[0], detail?: Parameters<SaveProgress>[1]): string {
  const pct = detail?.fraction != null ? ` ${Math.round(detail.fraction * 100)}%` : ""
  return step === "cover" ? `Uploading the cover${pct}` : "Saving the changes"
}

/** The loaded book in the shared form: PATCH of only what changed, cover management, delete. */
function EditForm({ book }: { book: Book }) {
  const router = useRouter()
  const qc = useQueryClient()
  const [saving, setSaving] = useState<string | null>(null)
  const initialValues = useMemo(() => valuesFromBook(book), [book])
  const initialCover = useMemo(() => existingCover(book.cover_image_id), [book.cover_image_id])

  return (
    <BookForm
      mode="edit"
      book={book}
      initialValues={initialValues}
      initialCover={initialCover}
      saving={saving}
      defaultOpen={["general", "cover"]}
      footer={<DangerZone book={book} />}
      onCancel={() => router.push(`/books/${book.id}`)}
      onSubmit={async ({ values, cover }) => {
        try {
          const updated = await updateBookFromForm(qc, book, initialValues, values, { before: initialCover, after: cover }, { progress: (step, detail) => setSaving(describe(step, detail)) })
          toast.success(`Saved "${updated.title}"`)
          router.push(`/books/${book.id}`)
        } finally {
          setSaving(null)
        }
      }}
    />
  )
}

/** `/books/[id]/edit`: header, loading and not-found states around the form. */
export function EditBook({ id }: { id: string }) {
  const { data: book, isPending, error } = useBook(id)
  const missing = isApiError(error) && error.status === 404

  if (isPending && !error) return <Skeleton className="h-96 w-full" />
  if (missing || !book)
    return (
      <EmptyState
        title={missing ? "That book is not in the library" : "The book could not be loaded"}
        description={missing ? "It may have been deleted." : "Check your connection and try again."}
        illustration={<BookX className="size-10 text-brass-text" strokeWidth={1.25} aria-hidden="true" />}
        action={
          <Button nativeButton={false} render={<Link href="/" />}>
            Back to the collection
          </Button>
        }
      />
    )
  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="mb-6 space-y-3">
        <Button variant="ghost" size="sm" className="-ml-2.5" nativeButton={false} render={<a href={`/books/${book.id}`} />}>
          <ArrowLeft aria-hidden="true" /> Back to the book
        </Button>
        <p className="eyebrow">Edit</p>
        <h1 className="font-display text-headline font-medium">{book.title}</h1>
      </div>
      <EditForm key={book.id} book={book} />
    </div>
  )
}
