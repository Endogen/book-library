"use client"

import { useQueryClient } from "@tanstack/react-query"
import { Loader2, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { isApiError } from "@/lib/api/errors"
import { qk } from "@/lib/api/keys"
import { booksApi } from "@/lib/api/resources"
import type { Book } from "@/lib/api/schemas/book"

interface DangerZoneProps {
  book: Book
}

/** Delete this book (and its cover and files) after an explicit confirmation. */
export function DangerZone({ book }: DangerZoneProps) {
  const router = useRouter()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await booksApi.remove(book.id)
      qc.removeQueries({ queryKey: qk.books.detail(book.id) })
      await Promise.all([qc.invalidateQueries({ queryKey: qk.books.all }), qc.invalidateQueries({ queryKey: qk.facets })])
      toast.success(`Deleted "${book.title}"`)
      router.push("/")
    } catch (e) {
      setError(isApiError(e) ? e.message : "The book could not be deleted. Try again.")
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="danger-title" className="space-y-3 border border-destructive/40 bg-destructive/5 p-5" data-testid="danger-zone">
      <div>
        <h2 id="danger-title" className="font-display text-lg font-medium text-destructive">
          Danger zone
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">Deleting removes the book, its cover and its digital copies from the library. This cannot be undone.</p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <AlertDialog>
        <AlertDialogTrigger render={<Button type="button" variant="destructive" className="min-h-11" disabled={busy} />}>
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />} Delete this book
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display">Delete &ldquo;{book.title}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>It will be gone from your collection for good, along with its cover and any files attached to it.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void remove()}>
              Delete forever
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
