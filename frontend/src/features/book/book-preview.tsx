"use client"

import { BookOpen, Pencil, ScrollText } from "lucide-react"
import type { ReactNode } from "react"
import { BookCover } from "@/components/codex/BookCover"
import { EmptyState } from "@/components/codex/EmptyState"
import { RarityBadge } from "@/components/codex/RarityBadge"
import { RatingStars } from "@/components/codex/RatingStars"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth, useBook } from "@/lib/api/hooks"
import type { Book } from "@/lib/api/schemas"
import { humanize } from "@/lib/filters/codec"
import { cn } from "@/lib/utils"

/** Chrome for the preview: the dialog. Both `/?book=<id>` and the intercepted `/books/[id]` use it. */
export function PreviewModal({ onClose, children, label }: { onClose: () => void; children: ReactNode; label: string }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl" aria-describedby={undefined}>
        <DialogTitle className="sr-only">{label}</DialogTitle>
        <DialogDescription className="sr-only">Book preview</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="eyebrow mb-1">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

function Facts({ book }: { book: Book }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-y border-border py-4 sm:grid-cols-3">
      {book.publisher && <Fact label="Publisher">{book.publisher}</Fact>}
      {book.published_date && <Fact label="Published">{book.published_date}</Fact>}
      {book.page_count && <Fact label="Pages"><span className="numeric">{book.page_count}</span></Fact>}
      {book.binding && <Fact label="Binding">{humanize(book.binding)}</Fact>}
      {book.language && <Fact label="Language">{book.language.toUpperCase()}</Fact>}
      {book.barcode && <Fact label="ISBN"><span className="font-mono text-[0.8125rem]">{book.barcode}</span></Fact>}
    </dl>
  )
}

function PreviewTitle({ book }: { book: Book }) {
  return (
    <>
      {book.series_name && (
        <p className="eyebrow mb-2">
          {book.series_name}
          {book.series_index !== null && ` · No. ${book.series_index}`}
        </p>
      )}
      <h2 className="font-display text-headline leading-tight font-medium">{book.title}</h2>
      {book.subtitle && <p className="mt-1 font-display text-lg text-muted-foreground italic">{book.subtitle}</p>}
      {book.authors.length > 0 && <p className="mt-2 text-sm font-medium">{book.authors.join(", ")}</p>}
    </>
  )
}

function PreviewMeta({ book }: { book: Book }) {
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <RatingStars value={book.rating} size={15} showNumber />
        {book.rarity && <RarityBadge rarity={book.rarity} />}
        {book.read_status && <Badge variant="outline">{humanize(book.read_status)}</Badge>}
      </div>
      {book.summary && <p className="mt-4 line-clamp-5 text-sm leading-relaxed text-muted-foreground">{book.summary}</p>}
      <div className="mt-4">
        <Facts book={book} />
      </div>
      {book.tags.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Tags">
          {book.tags.slice(0, 8).map((t) => (
            <li key={t}>
              <Badge variant="secondary">{t}</Badge>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function PreviewActions({ book }: { book: Book }) {
  const { authenticated } = useAuth()
  const canRead = book.has_file || book.files.length > 0
  return (
    <div className="mt-5 flex flex-wrap gap-2">
      {/* Hard navigation on purpose: soft links to /books/[id] are intercepted back into this modal. */}
      <a href={`/books/${book.id}`} className={buttonVariants({ variant: "default" })}>
        <BookOpen aria-hidden="true" /> Open
      </a>
      {canRead && (
        <a href={`/books/${book.id}/read`} className={buttonVariants({ variant: "outline" })}>
          <ScrollText aria-hidden="true" /> Read
        </a>
      )}
      {authenticated && (
        <a href={`/books/${book.id}/edit`} className={buttonVariants({ variant: "ghost" })}>
          <Pencil aria-hidden="true" /> Edit
        </a>
      )}
    </div>
  )
}

function PreviewBody({ book }: { book: Book }) {
  return (
    <div className="grid gap-6 sm:grid-cols-[11rem_1fr]">
      <BookCover book={book} layoutId={`cover-${book.id}`} elevation="lifted" priority alt="" className="mx-auto w-40 sm:w-full" />
      <div className="min-w-0">
        <PreviewTitle book={book} />
        <PreviewMeta book={book} />
        <PreviewActions book={book} />
      </div>
    </div>
  )
}

function PreviewSkeleton() {
  return (
    <div className="grid gap-6 sm:grid-cols-[11rem_1fr]" aria-busy="true" aria-label="Loading book">
      <Skeleton className={cn("mx-auto aspect-[2/3] w-40 sm:w-full")} />
      <div className="space-y-3">
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-24 w-full" />
      </div>
    </div>
  )
}

/** Content of the preview. WAVE 2: replaces the internals (keep the `{ bookId }` prop). */
export function BookPreview({ bookId }: { bookId: string }) {
  const { data, isPending, isError, error, refetch } = useBook(bookId)
  if (isPending) return <PreviewSkeleton />
  if (isError || !data)
    return (
      <EmptyState
        role="alert"
        title="Could not open this book"
        description={error?.message}
        action={<Button onClick={() => refetch()}>Try again</Button>}
      />
    )
  return <PreviewBody book={data} />
}
