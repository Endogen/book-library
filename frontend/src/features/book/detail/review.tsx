"use client"

import { PenLine } from "lucide-react"
import { useCallback, useId, useState, type FormEvent } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { useAuth } from "@/lib/api/hooks"
import { useSetReview } from "@/lib/api/records-hooks"
import type { Book } from "@/lib/api/schemas"
import { cn } from "@/lib/utils"

function ReviewForm({ book, onDone }: { book: Book; onDone: () => void }) {
  const save = useSetReview(book.id)
  const [text, setText] = useState(book.review ?? "")
  const id = useId()
  const next = text.trim() || null
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (next === book.review) return onDone()
    save.mutate(next, { onSuccess: () => toast.success(next ? "Review saved" : "Review removed"), onError: () => toast.error("Could not save the review") })
    onDone()
  }
  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <label htmlFor={id} className="sr-only">
        Your review
      </label>
      <Textarea id={id} rows={7} value={text} maxLength={20000} autoFocus onChange={(e) => setText(e.target.value)} placeholder="What did you make of it?" className="font-display text-base leading-relaxed md:text-base" />
      <DialogFooter className="sm:justify-between">
        {book.review ? (
          <Button type="button" variant="ghost" className="text-destructive hover:text-destructive sm:mr-auto" onClick={() => setText("")}>
            Clear
          </Button>
        ) : (
          <span />
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner />} Save review
          </Button>
        </div>
      </DialogFooter>
    </form>
  )
}

function ReviewDialog({ book, open, onClose }: { book: Book; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{book.review ? "Edit your review" : "Write a review"}</DialogTitle>
          <DialogDescription>Public, like your rating. Notes stay private.</DialogDescription>
        </DialogHeader>
        {open && <ReviewForm book={book} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

/** The review, set like a pull quote under the rating; clamped, with "Read more" when it runs long. */
function ReviewText({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  const id = useId()
  const measure = useCallback((el: HTMLQuoteElement | null) => {
    if (!el) return
    const check = () => setCut((was) => was || el.scrollHeight > el.clientHeight + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <>
      <blockquote id={id} ref={measure} className={cn("font-display text-lg leading-snug whitespace-pre-line text-pretty italic sm:text-xl", !open && "line-clamp-4")}>
        {text}
      </blockquote>
      {(cut || open) && (
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className="mt-1 min-h-8 text-xs font-semibold tracking-wide text-brass-text uppercase underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/70">
          {open ? "Show less" : "Read more"}
        </button>
      )}
    </>
  )
}

/**
 * Where the review will stand, before there is one: the same rule and type as a written review, dashed and quiet, so
 * the invitation sits in the layout's own place (a block of its own, never beside the stats).
 */
function EmptyReview({ onWrite }: { onWrite: () => void }) {
  return (
    <button
      type="button"
      aria-label="Write a review"
      onClick={onWrite}
      className="group mt-5 flex w-full max-w-xl items-baseline gap-3 border-l-2 border-dashed border-brass/50 py-1 pl-4 text-left outline-none transition-colors hover:border-brass focus-visible:ring-2 focus-visible:ring-ring/70 print:hidden"
    >
      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold tracking-wide text-brass-text uppercase">
        <PenLine aria-hidden="true" className="size-3.5" /> Write a review
      </span>
      <span className="truncate font-display text-base text-muted-foreground italic transition-colors group-hover:text-foreground">What did you make of it?</span>
    </button>
  )
}

/** The owner's review in the hero, near the rating: public. The owner writes or edits it in place. */
export function HeroReview({ book }: { book: Book }) {
  const { authenticated } = useAuth()
  const [editing, setEditing] = useState(false)
  if (!book.review && !authenticated) return null
  return (
    <>
      {book.review ? (
        <figure className="mt-5 max-w-xl border-l-2 border-brass/70 pl-4" data-review="">
          <ReviewText text={book.review} />
          <figcaption className="mt-1.5 flex items-center gap-2">
            <span className="eyebrow">{authenticated ? "Your review" : "The owner’s review"}</span>
            {authenticated && (
              <Button type="button" variant="ghost" size="icon-xs" aria-label="Edit your review" onClick={() => setEditing(true)} className="text-muted-foreground print:hidden">
                <PenLine aria-hidden="true" />
              </Button>
            )}
          </figcaption>
        </figure>
      ) : (
        <EmptyReview onWrite={() => setEditing(true)} />
      )}
      {authenticated && <ReviewDialog book={book} open={editing} onClose={() => setEditing(false)} />}
    </>
  )
}
