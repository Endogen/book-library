"use client"

import { Download, Tag, Trash2, X } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useAuthUi } from "@/features/auth/auth-ui"
import { useAuth, useBulkTag, useDeleteBooks, useExportBooks } from "@/lib/api/hooks"
import type { BookSummary } from "@/lib/api/schemas"
import { spring } from "@/lib/motion"
import { pluralize } from "@/lib/format"
import type { SelectionApi } from "./selection"

function parseTags(raw: string): string[] {
  return [...new Set(raw.split(",").map((t) => t.trim()).filter(Boolean))]
}

function TagDialog({ open, onOpenChange, books, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; books: BookSummary[]; onDone: () => void }) {
  const [value, setValue] = useState("")
  const tag = useBulkTag()
  const tags = parseTags(value)
  const apply = (mode: "add" | "remove") => (e?: FormEvent) => {
    e?.preventDefault()
    if (tags.length === 0) return
    tag.mutate(
      { books, ...(mode === "add" ? { add: tags } : { remove: tags }) },
      {
        onSuccess: () => {
          toast.success(`${mode === "add" ? "Tagged" : "Untagged"} ${pluralize(books.length, "book")}.`)
          setValue("")
          onOpenChange(false)
          onDone()
        },
        onError: (err) => toast.error(err.message),
      },
    )
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Tag {pluralize(books.length, "book")}</DialogTitle>
          <DialogDescription>Separate several tags with commas.</DialogDescription>
        </DialogHeader>
        <form onSubmit={apply("add")} className="grid gap-2">
          <Label htmlFor="bulk-tags">Tags</Label>
          <Input id="bulk-tags" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="signed, to-lend, gift" />
        </form>
        <DialogFooter>
          <Button variant="outline" disabled={tags.length === 0 || tag.isPending} onClick={() => apply("remove")()}>
            Remove tags
          </Button>
          <Button disabled={tags.length === 0 || tag.isPending} onClick={() => apply("add")()}>
            Add tags
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface BulkBarProps {
  selection: SelectionApi
  /** Loaded books, to resolve selected ids to objects. */
  books: BookSummary[]
}

/** Floating action bar while books are selected: export, tag, delete (owner only). */
export function BulkBar({ selection, books }: BulkBarProps) {
  const { authenticated } = useAuth()
  const { openLogin } = useAuthUi()
  const exporter = useExportBooks()
  const remover = useDeleteBooks()
  const [tagging, setTagging] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const ids = [...selection.selected]
  const chosen = books.filter((b) => selection.selected.has(b.id))
  const gate = (action: () => void) => () => (authenticated ? action() : openLogin())

  const doExport = () =>
    exporter.mutate(ids, {
      onSuccess: ({ blob, filename }) => {
        const url = URL.createObjectURL(blob)
        const a = Object.assign(document.createElement("a"), { href: url, download: filename })
        a.click()
        URL.revokeObjectURL(url)
        toast.success(`Exported ${pluralize(ids.length, "book")}.`)
      },
      onError: (err) => toast.error(err.message),
    })
  const doDelete = () =>
    remover.mutate(ids, {
      onSuccess: (n) => {
        toast.success(`Deleted ${pluralize(n, "book")}.`)
        selection.clear()
      },
      onError: (err) => toast.error(err.message),
    })

  return (
    <>
      <AnimatePresence>
        {selection.active && (
          <motion.div
            role="region"
            aria-label="Bulk actions"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={spring.smooth}
            className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3 md:bottom-6"
          >
            <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1.5 border border-rule-strong bg-popover px-3 py-2 shadow-float">
              <p className="numeric mr-1 px-1 text-sm font-medium" aria-live="polite">
                {selection.count} selected
              </p>
              <Button size="sm" variant="ghost" onClick={selection.selectAll}>
                Select all
              </Button>
              <Button size="sm" variant="outline" disabled={selection.count === 0 || exporter.isPending} onClick={gate(doExport)}>
                <Download aria-hidden="true" /> Export
              </Button>
              <Button size="sm" variant="outline" disabled={selection.count === 0} onClick={gate(() => setTagging(true))}>
                <Tag aria-hidden="true" /> Tag
              </Button>
              <Button size="sm" variant="destructive" disabled={selection.count === 0 || remover.isPending} onClick={gate(() => setConfirming(true))}>
                <Trash2 aria-hidden="true" /> Delete
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label="Clear selection" onClick={selection.clear}>
                <X aria-hidden="true" />
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <TagDialog open={tagging} onOpenChange={setTagging} books={chosen} onDone={selection.clear} />
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {pluralize(ids.length, "book")}?</AlertDialogTitle>
            <AlertDialogDescription>This removes the records, their covers and any digital copies. It cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep them</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={doDelete}>
              Delete {ids.length}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
