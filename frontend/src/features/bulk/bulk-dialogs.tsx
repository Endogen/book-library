"use client"

import { useId, useState, type FormEvent } from "react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { pluralize } from "@/lib/format"
import { deletePolicy, parseTagInput } from "./bulk-ops"
import { useBulkDelete, useBulkTagging } from "./use-bulk-actions"

interface TagDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Every selected book, loaded or not: the server applies the edit. */
  ids: readonly string[]
  /** Called after a successful edit (the bar clears the selection). */
  onDone: () => void
}

export function BulkTagDialog({ open, onOpenChange, ids, onDone }: TagDialogProps) {
  const [value, setValue] = useState("")
  const inputId = useId()
  const tags = parseTagInput(value)
  const tagging = useBulkTagging((ok) => {
    if (!ok) return
    setValue("")
    onOpenChange(false)
    onDone()
  })
  const run = (mode: "add" | "remove") => {
    if (tags.length > 0) tagging.mutate({ ids, ...(mode === "add" ? { add: tags } : { remove: tags }) })
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    run("add")
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Tag {pluralize(ids.length, "book")}</DialogTitle>
          <DialogDescription>Separate several tags with commas. Adding keeps a book&apos;s other tags.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-2">
          <Label htmlFor={inputId}>Tags</Label>
          <Input id={inputId} autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="signed, to-lend, gift" autoComplete="off" />
          {tags.length > 0 && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {pluralize(tags.length, "tag")}: {tags.join(", ")}
            </p>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" disabled={tags.length === 0 || tagging.isPending} onClick={() => run("remove")}>
            Remove tags
          </Button>
          <Button disabled={tags.length === 0 || tagging.isPending} onClick={() => run("add")}>
            {tagging.isPending ? "Working…" : "Add tags"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface DeleteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  ids: readonly string[]
  onDone: () => void
}

export function BulkDeleteDialog({ open, onOpenChange, ids, onDone }: DeleteDialogProps) {
  const [typed, setTyped] = useState("")
  const inputId = useId()
  const policy = deletePolicy(ids.length)
  const remover = useBulkDelete((ok) => {
    onOpenChange(false)
    setTyped("")
    if (ok) onDone()
  })
  const confirmed = !policy.requiresTyping || typed.trim() === policy.phrase
  const close = (next: boolean) => {
    if (!next) setTyped("")
    onOpenChange(next)
  }
  return (
    <AlertDialog open={open} onOpenChange={close}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {pluralize(ids.length, "book")}?</AlertDialogTitle>
          <AlertDialogDescription>
            This removes the records, their covers and any digital copies. It cannot be undone. Export them first if you may want them back.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {policy.requiresTyping && (
          <div className="grid gap-2">
            <Label htmlFor={inputId}>
              Type <span className="font-mono font-semibold">{policy.phrase}</span> to confirm
            </Label>
            <Input id={inputId} autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Keep them</AlertDialogCancel>
          <Button variant="destructive" disabled={!confirmed || remover.isPending} onClick={() => remover.mutate(ids)}>
            {remover.isPending ? "Deleting…" : `Delete ${ids.length}`}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
