"use client"

import { useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, BookX } from "lucide-react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { EmptyState } from "@/components/codex/EmptyState"
import { buttonVariants } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useBook } from "@/lib/api/hooks"
import { isApiError } from "@/lib/api/errors"
import type { Book } from "@/lib/api/schemas/book"
import { safeReturnTo } from "@/lib/return-to"
import { BookForm } from "./book-form"
import { existingCover } from "./cover"
import { DangerZone } from "./danger-zone"
import { valuesFromBook } from "./model"
import { useLeaveEdit } from "./leave-edit"
import { updateBookFromForm, type SaveProgress } from "./save"
import { useSharedCover } from "./shared-cover"
import { withBase } from "@/lib/base-path"

function describe(step: Parameters<SaveProgress>[0], detail?: Parameters<SaveProgress>[1]): string {
  const pct = detail?.fraction != null ? ` ${Math.round(detail.fraction * 100)}%` : ""
  return step === "cover" ? `Uploading the cover${pct}` : "Saving the changes"
}

/**
 * The loaded book in the shared form: PATCH of only what changed, cover management, delete. Opened from a shared
 * picture (`?shared=1`), it waits for the picture and starts with it as the new cover, the crop/rotate editor open.
 */
function EditForm({ book, from }: { book: Book; from: string | null }) {
  const leave = useLeaveEdit(from, book.id)
  const qc = useQueryClient()
  const [saving, setSaving] = useState<string | null>(null)
  const initialValues = useMemo(() => valuesFromBook(book), [book])
  const initialCover = useMemo(() => existingCover(book.cover_image_id), [book.cover_image_id])
  const shared = useSharedCover()

  if (shared.waiting) return <Skeleton className="h-96 w-full" />
  return (
    <BookForm
      mode="edit"
      book={book}
      initialValues={initialValues}
      initialCover={initialCover}
      startCover={shared.cover}
      saving={saving}
      defaultOpen={["general", "cover"]}
      footer={<DangerZone book={book} />}
      onCancel={leave.cancel}
      onSubmit={async ({ values, cover }) => {
        try {
          const updated = await updateBookFromForm(qc, book, initialValues, values, { before: initialCover, after: cover }, { progress: (step, detail) => setSaving(describe(step, detail)) })
          toast.success(`Saved "${updated.title}"`)
          leave.done()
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
  // Where the edit was opened (popup over a list, the detail page, ...): Cancel and Save return there.
  const from = safeReturnTo(useSearchParams().get("from"))
  const backTo = from ?? `/books/${id}`
  const missing = isApiError(error) && error.status === 404

  if (isPending && !error) return <Skeleton className="h-96 w-full" />
  if (missing || !book)
    return (
      <EmptyState
        title={missing ? "That book is not in the library" : "The book could not be loaded"}
        description={missing ? "It may have been deleted." : "Check your connection and try again."}
        illustration={<BookX className="size-10 text-brass-text" strokeWidth={1.25} aria-hidden="true" />}
        action={
          <Link href="/" className={buttonVariants()}>
            Back to the collection
          </Link>
        }
      />
    )
  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="mb-6 space-y-3">
        <a href={withBase(backTo)} className={buttonVariants({ variant: "ghost", size: "sm", className: "-ml-2.5" })}>
          <ArrowLeft aria-hidden="true" /> {from ? "Back" : "Back to the book"}
        </a>
        <p className="eyebrow">Edit</p>
        <h1 className="font-display text-headline font-medium">{book.title}</h1>
      </div>
      <EditForm key={book.id} book={book} from={from} />
    </div>
  )
}
