"use client"

import { CircleCheck, Pencil, Plus } from "lucide-react"
import { BookCover } from "@/components/codex/BookCover"
import { PaperCard } from "@/components/codex/PaperCard"
import { Button, buttonVariants } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useBook } from "@/lib/api/hooks"
import { withBase } from "@/lib/base-path"

interface DoneStepProps {
  bookId: string
  /** Primary action label: "Scan the next one" / "Photograph another". */
  againLabel: string
  onAgain: () => void
}

/** Success screen: the saved book, "add another" (camera still warm) and "open book". */
export function DoneStep({ bookId, againLabel, onAgain }: DoneStepProps) {
  const { data: book, isPending } = useBook(bookId)
  return (
    <PaperCard padding="lg" corners={["tr", "bl"]} className="mx-auto max-w-xl" >
      <div className="flex flex-col items-center gap-5 text-center sm:flex-row sm:text-left" data-testid="done-step">
        <div className="w-28 shrink-0">
          {isPending || !book ? <Skeleton className="aspect-[2/3] w-full" /> : <BookCover book={book} alt="" priority />}
        </div>
        <div className="min-w-0 flex-1 space-y-4">
          <div>
            <p className="eyebrow flex items-center justify-center gap-1.5 text-forest sm:justify-start dark:text-success">
              <CircleCheck className="size-4" aria-hidden="true" /> Saved to your library
            </p>
            <p className="mt-2 font-display text-2xl leading-tight font-medium">{book?.title ?? "Your book"}</p>
            {book && book.authors.length > 0 && <p className="mt-1 text-sm text-muted-foreground">{book.authors.join(", ")}</p>}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button size="lg" variant="brass" className="min-h-12" onClick={onAgain} autoFocus>
              <Plus aria-hidden="true" /> {againLabel}
            </Button>
            <a href={withBase(`/books/${bookId}`)} className={buttonVariants({ size: "lg", variant: "outline", className: "min-h-12" })}>
              Open book
            </a>
          </div>
          <a href={withBase(`/books/${bookId}/edit`)} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-brass-text underline underline-offset-4">
            <Pencil className="size-3.5" aria-hidden="true" /> Edit details
          </a>
        </div>
      </div>
    </PaperCard>
  )
}
