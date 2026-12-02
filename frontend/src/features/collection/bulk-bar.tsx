"use client"

import { Download, Tag, Trash2, X } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { useAuthUi } from "@/features/auth/auth-ui"
import { BulkDeleteDialog, BulkTagDialog } from "@/features/bulk/bulk-dialogs"
import { useExportSelection } from "@/features/bulk/use-bulk-actions"
import { useAuth } from "@/lib/api/hooks"
import type { BookSummary } from "@/lib/api/schemas"
import { spring } from "@/lib/motion"
import type { SelectionApi } from "./selection"

interface BulkBarProps {
  selection: SelectionApi
  /** Loaded books, to resolve selected ids to objects. */
  books: BookSummary[]
}

/** Floating action bar while books are selected: export, tag, delete (owner only). The work lives in `features/bulk`. */
export function BulkBar({ selection, books }: BulkBarProps) {
  const { authenticated } = useAuth()
  const { openLogin } = useAuthUi()
  const exportSelection = useExportSelection()
  const [tagging, setTagging] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const ids = [...selection.selected]
  const chosen = books.filter((b) => selection.selected.has(b.id))
  const gate = (action: () => void) => () => (authenticated ? action() : openLogin())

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
              <Button size="sm" variant="outline" disabled={selection.count === 0} onClick={gate(() => exportSelection(chosen))}>
                <Download aria-hidden="true" /> Export
              </Button>
              <Button size="sm" variant="outline" disabled={selection.count === 0} onClick={gate(() => setTagging(true))}>
                <Tag aria-hidden="true" /> Tag
              </Button>
              <Button size="sm" variant="destructive" disabled={selection.count === 0} onClick={gate(() => setConfirming(true))}>
                <Trash2 aria-hidden="true" /> Delete
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label="Clear selection" onClick={selection.clear}>
                <X aria-hidden="true" />
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <BulkTagDialog open={tagging} onOpenChange={setTagging} books={chosen} onDone={selection.clear} />
      <BulkDeleteDialog open={confirming} onOpenChange={setConfirming} ids={ids} onDone={selection.clear} />
    </>
  )
}
