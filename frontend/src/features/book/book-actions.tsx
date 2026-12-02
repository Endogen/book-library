"use client"

import { BookOpen, Link2, Pencil, ScrollText, Trash2 } from "lucide-react"
import { usePathname, useSearchParams } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button, buttonVariants } from "@/components/ui/button"
import { useAuth, useDeleteBooks } from "@/lib/api/hooks"
import type { Book } from "@/lib/api/schemas"
import { copyText } from "@/lib/clipboard"
import { collectionReturnUrl, editHref } from "@/lib/return-to"
import { cn } from "@/lib/utils"
import { isReadable } from "./lib/sections"
import { previewUrl } from "./use-preview-nav"

/** Copies the link people can share: the preview URL from the collection, or the detail page itself. */
export function CopyLinkButton({ book, target, className }: { book: Pick<Book, "id" | "title">; target: "preview" | "detail"; className?: string }) {
  const onClick = async () => {
    const origin = window.location.origin
    const url = target === "preview" ? previewUrl(origin, book.id) : `${origin}/books/${encodeURIComponent(book.id)}`
    if (await copyText(url)) toast.success("Link copied", { description: book.title })
    else toast.error("Could not copy the link", { description: url })
  }
  return (
    <Button type="button" variant="ghost" size="icon" className={className} onClick={onClick} aria-label={`Copy link to ${book.title}`}>
      <Link2 aria-hidden="true" />
    </Button>
  )
}

/** Delete with a confirmation dialog. Owner only: callers render it for authenticated users. */
export function DeleteBookButton({ book, onDeleted, className, label = "Delete" }: { book: Pick<Book, "id" | "title">; onDeleted: () => void; className?: string; label?: string }) {
  const [open, setOpen] = useState(false)
  const remove = useDeleteBooks()
  const confirm = async () => {
    try {
      await remove.mutateAsync([book.id])
      setOpen(false)
      toast.success("Book deleted", { description: book.title })
      onDeleted()
    } catch (error) {
      toast.error("Could not delete the book", { description: error instanceof Error ? error.message : undefined })
    }
  }
  return (
    <>
      <Button type="button" variant="ghost" className={cn("text-destructive hover:bg-destructive/10 hover:text-destructive", className)} onClick={() => setOpen(true)}>
        <Trash2 aria-hidden="true" /> {label}
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{book.title}”?</AlertDialogTitle>
            <AlertDialogDescription>The book, its notes, price history and attached files are removed from your collection. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={remove.isPending} onClick={confirm}>
              {remove.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

interface ActionsProps {
  book: Book
  /** Where the buttons are shown: the preview offers "Open details", the detail page does not. */
  context: "preview" | "detail"
  onDeleted: () => void
  className?: string
}

/** Every action on an opened book. Read online only appears with a readable digital copy; Edit and Delete only for the owner. */
export function BookActions({ book, context, onDeleted, className }: ActionsProps) {
  const { authenticated } = useAuth()
  const pathname = usePathname()
  const search = useSearchParams()
  // From the preview popup, editing remembers the collection view behind it so Cancel can skip the popup.
  const editFrom = context === "preview" ? collectionReturnUrl(pathname, search) : null
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {/* Hard navigation on purpose: soft links to /books/[id] are intercepted back into the preview modal. */}
      {context === "preview" && (
        <a href={`/books/${book.id}`} className={buttonVariants({ variant: "default" })}>
          <BookOpen aria-hidden="true" /> Open details
        </a>
      )}
      {isReadable(book) && (
        <a href={`/books/${book.id}/read`} className={buttonVariants({ variant: context === "preview" ? "outline" : "brass" })}>
          <ScrollText aria-hidden="true" /> Read online
        </a>
      )}
      <CopyLinkButton book={book} target={context} />
      {authenticated && (
        <>
          <a href={editHref(book.id, editFrom)} className={buttonVariants({ variant: "ghost" })}>
            <Pencil aria-hidden="true" /> Edit
          </a>
          <DeleteBookButton book={book} onDeleted={onDeleted} />
        </>
      )}
    </div>
  )
}
