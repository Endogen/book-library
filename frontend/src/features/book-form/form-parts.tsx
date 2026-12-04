"use client"

import { History, Loader2, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { useAuthUi } from "@/features/auth"
import type { Draft } from "./draft"
import type { Failure, SectionId } from "./types"
import { withBase } from "@/lib/base-path"

export const SECTION_TITLES: Record<SectionId, { title: string; hint: string }> = {
  general: { title: "General", hint: "Title, authors, ISBN, publisher" },
  collector: { title: "Collector", hint: "Tags, condition, purchase, reading, notes" },
  live: { title: "Live", hint: "Current price and availability" },
  cover: { title: "Cover and media", hint: "Picture of the book" },
  files: { title: "Digital copy", hint: "EPUB, PDF, text" },
  dimensions: { title: "Dimensions", hint: "Size on the shelf" },
}

const CREATE_SECTIONS: SectionId[] = ["general", "collector", "cover", "files", "dimensions"]
const EDIT_SECTIONS: SectionId[] = ["general", "collector", "live", "cover", "files", "dimensions"]
export const sectionsFor = (mode: "create" | "edit"): SectionId[] => (mode === "edit" ? EDIT_SECTIONS : CREATE_SECTIONS)

export function DraftBanner({ draft, onRestore, onDiscard }: { draft: Draft; onRestore: () => void; onDiscard: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 border border-brass/60 bg-brass/10 px-4 py-3 text-sm">
      <History className="size-5 text-brass-text" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        You have an unsaved draft{draft.values.title ? ` of "${draft.values.title}"` : ""} from {new Date(draft.savedAt).toLocaleString()}.
      </p>
      <Button type="button" size="sm" onClick={onRestore}>
        Restore draft
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onDiscard}>
        Discard
      </Button>
    </div>
  )
}

export function SubmitFailure({ failure }: { failure: Failure }) {
  const { openLogin } = useAuthUi()
  return (
    <div role="alert" className="flex flex-wrap items-start gap-3 border border-destructive/50 bg-destructive/5 px-4 py-3 text-sm text-destructive">
      <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{failure.message}</span>
      {failure.existingId && (
        <a href={withBase(`/books/${failure.existingId}`)} className="min-h-8 underline underline-offset-4">
          View the existing copy
        </a>
      )}
      {failure.unauthorized && (
        <Button type="button" size="sm" onClick={openLogin}>
          Sign in
        </Button>
      )}
    </div>
  )
}

interface SectionsProps {
  ids: SectionId[]
  open: string[]
  onOpenChange: (open: string[]) => void
  render: (id: SectionId) => ReactNode
}

/**
 * Sections whose content must survive being collapsed: "Digital copy" holds uploads in flight (progress, cancel,
 * errors), which a closed panel would otherwise unmount while the XHR carries on unseen.
 */
const KEEP_MOUNTED: ReadonlySet<SectionId> = new Set(["files"])

export function Sections({ ids, open, onOpenChange, render }: SectionsProps) {
  return (
    <Accordion multiple value={open} onValueChange={(v) => onOpenChange(v as string[])} className="border-y border-border">
      {ids.map((id) => (
        <AccordionItem key={id} value={id} data-section={id} className="border-border">
          <AccordionTrigger className="items-center gap-3 px-1 py-4 text-left hover:no-underline touch:min-h-14">
            <span>
              <span className="block font-display text-lg font-medium">{SECTION_TITLES[id].title}</span>
              <span className="block text-xs font-normal text-muted-foreground">{SECTION_TITLES[id].hint}</span>
            </span>
          </AccordionTrigger>
          <AccordionContent keepMounted={KEEP_MOUNTED.has(id)} className="px-1 pt-1 pb-6">
            {render(id)}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}

interface ActionBarProps {
  status: string
  pending: boolean
  submitDisabled: boolean
  submitLabel: string
  onCancel: () => void
}

/** Sticky save bar: above the mobile tab bar, flush to the bottom from md up. */
export function ActionBar({ status, pending, submitDisabled, submitLabel, onCancel }: ActionBarProps) {
  return (
    <div className="safe-px sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 -mx-4 flex items-center gap-3 border-t border-rule-strong bg-card/95 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 md:bottom-0 lg:-mx-8 lg:px-8">
      <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground" role="status" aria-live="polite">
        {status}
      </p>
      <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
        Cancel
      </Button>
      <Button type="submit" size="lg" variant="brass" disabled={submitDisabled} className="min-w-32 touch:h-12">
        {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
        {submitLabel}
      </Button>
    </div>
  )
}
