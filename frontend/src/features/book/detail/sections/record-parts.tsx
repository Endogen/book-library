"use client"

import { Pencil, Trash2 } from "lucide-react"
import { useId, useState, type ReactNode } from "react"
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
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { isApiError } from "@/lib/api/errors"
import { cn } from "@/lib/utils"

/** A labelled field of the records' dialogs (the wishlist's look: small-caps label, hint or error under the control). */
export function DialogField({ label, hint, error, className, children }: { label: string; hint?: ReactNode; error?: string | null; className?: string; children: (id: string, describedBy: string | undefined) => ReactNode }) {
  const id = useId()
  const noteId = `${id}-note`
  const note = error ?? hint
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <label htmlFor={id} className="eyebrow block">
        {label}
      </label>
      {children(id, note ? noteId : undefined)}
      {note && (
        <p id={noteId} role={error ? "alert" : undefined} className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")}>
          {note}
        </p>
      )}
    </div>
  )
}

export function DateInput({ label, value, onChange, error, hint, className }: { label: string; value: string; onChange: (v: string) => void; error?: string | null; hint?: ReactNode; className?: string }) {
  return (
    <DialogField label={label} error={error} hint={hint} className={className}>
      {(id, describedBy) => <Input id={id} type="date" value={value} aria-invalid={!!error || undefined} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)} />}
    </DialogField>
  )
}

export function NoteInput({ label = "Note", value, onChange, hint = "Only you see notes.", rows = 3 }: { label?: string; value: string; onChange: (v: string) => void; hint?: ReactNode; rows?: number }) {
  return (
    <DialogField label={label} hint={hint}>
      {(id, describedBy) => <Textarea id={id} rows={rows} value={value} maxLength={20000} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)} />}
    </DialogField>
  )
}

/** The server's refusal, in its own words (409 / 422 carry a sentence meant for people). */
export function SaveError({ error }: { error: unknown }) {
  if (!error) return null
  return (
    <p role="alert" className="text-sm text-destructive">
      {isApiError(error) ? error.message : "That did not save. Try again."}
    </p>
  )
}

/** `""` -> null, for optional text and dates. */
export const orNull = (v: string): string | null => v.trim() || null

interface RowActionsProps {
  className?: string
  /** Names the row for screen readers: "Edit read of March 2024", "Delete quote from page 42". */
  label: string
  onEdit: () => void
  confirmTitle: string
  confirmText: string
  onDelete: () => Promise<unknown>
}

/** Edit and delete (after a confirmation) for one row of a log. */
export function RowActions({ label, onEdit, confirmTitle, confirmText, onDelete, className = "-my-1" }: RowActionsProps) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    setBusy(true)
    try {
      await onDelete()
      setOpen(false)
    } catch (error) {
      toast.error("Could not delete it", { description: isApiError(error) ? error.message : undefined })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={cn("flex shrink-0 items-center print:hidden", className)}>
      <Button type="button" variant="ghost" size="icon-sm" onClick={onEdit} aria-label={`Edit ${label}`} className="text-muted-foreground hover:text-foreground">
        <Pencil aria-hidden="true" />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" onClick={() => setOpen(true)} aria-label={`Delete ${label}`} className="text-muted-foreground hover:text-destructive">
        <Trash2 aria-hidden="true" />
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>{confirmText}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={() => void remove()}>
              {busy ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** The quiet invitation an empty log shows its owner: one line and the way to start. */
export function QuietEmpty({ icon, children, actions }: { icon: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border border-dashed border-rule-strong px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <p className="flex items-start gap-3 text-sm text-muted-foreground">
        <span className="mt-0.5 shrink-0 text-brass-text">{icon}</span>
        <span>{children}</span>
      </p>
      {actions && <div className="flex flex-wrap gap-2 print:hidden">{actions}</div>}
    </div>
  )
}
