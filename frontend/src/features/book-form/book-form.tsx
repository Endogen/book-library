"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { History, Loader2, TriangleAlert } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { FormProvider, useForm, useWatch, type FieldErrors } from "react-hook-form"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Button } from "@/components/ui/button"
import { isApiError } from "@/lib/api/errors"
import type { Book } from "@/lib/api/schemas/book"
import { ProvenanceProvider } from "./fields"
import { CoverField } from "./cover-field"
import { sameCover, type CoverState } from "./cover"
import { clearDraft, hasContent, loadDraft, saveDraft, type Draft } from "./draft"
import { FilesSection, type QueuedFile } from "./files-section"
import { SECTION_OF, bookFormSchema, fieldErrorsFromApi, type BookFormValues } from "./model"
import { CollectorSection, DimensionsSection, GeneralSection, LiveSection } from "./sections"
import { useUnsavedGuard } from "./use-unsaved-guard"

type SectionId = "general" | "collector" | "live" | "cover" | "files" | "dimensions"

export interface BookFormSubmit {
  values: BookFormValues
  cover: CoverState
  files: QueuedFile[]
}

interface BookFormProps {
  mode: "create" | "edit"
  initialValues: BookFormValues
  initialCover: CoverState
  /** Existing book (edit): files, live block and the book id for immediate uploads. */
  book?: Book
  /** Awaited on save. Throw an ApiError(422) to put field errors inline. */
  onSubmit: (data: BookFormSubmit) => Promise<void>
  onCancel: () => void
  submitLabel?: string
  /** localStorage draft key (new books, manual flow). */
  draftKey?: string
  /** Labels shown as small badges for values that came from a provider, until edited. */
  provenance?: Partial<Record<keyof BookFormValues, string>>
  /** Create mode: jump to the barcode result step for the typed ISBN. */
  onLookupBarcode?: (code: string) => void
  /** Extra content under the sections (the danger zone on the edit page). */
  footer?: ReactNode
  /** Sections open on first render. */
  defaultOpen?: SectionId[]
  /** Status line while saving ("Uploading cover 40%"). */
  saving?: string | null
  title?: string
  /** Tells the parent whether there is unsaved work (drives the guard and the success hand-off). */
  onDirtyChange?: (dirty: boolean) => void
}

const SECTION_TITLES: Record<SectionId, { title: string; hint: string }> = {
  general: { title: "General", hint: "Title, authors, ISBN, publisher" },
  collector: { title: "Collector", hint: "Tags, condition, purchase, reading, notes" },
  live: { title: "Live", hint: "Current price and availability" },
  cover: { title: "Cover and media", hint: "Picture of the book" },
  files: { title: "Digital copy", hint: "EPUB, PDF, text" },
  dimensions: { title: "Dimensions", hint: "Size on the shelf" },
}

function DraftBanner({ draft, onRestore, onDiscard }: { draft: Draft; onRestore: () => void; onDiscard: () => void }) {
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

function sectionsWithErrors(errors: FieldErrors<BookFormValues>): SectionId[] {
  const found = new Set<SectionId>()
  for (const key of Object.keys(errors) as (keyof BookFormValues)[]) found.add(SECTION_OF[key])
  return [...found]
}

/** Shared by the add wizard and the edit page: sectioned, validated, guarded, mobile-first. */
export function BookForm({
  mode,
  initialValues,
  initialCover,
  book,
  onSubmit,
  onCancel,
  submitLabel,
  draftKey,
  provenance,
  onLookupBarcode,
  footer,
  defaultOpen = ["general"],
  saving,
  onDirtyChange,
}: BookFormProps) {
  const form = useForm<BookFormValues>({ resolver: zodResolver(bookFormSchema), defaultValues: initialValues, mode: "onTouched" })
  const { handleSubmit, reset, setError, setFocus, control, formState } = form
  const [open, setOpen] = useState<string[]>(defaultOpen)
  const [cover, setCover] = useState<CoverState>(initialCover)
  const [queue, setQueue] = useState<QueuedFile[]>([])
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(() => (draftKey ? loadDraft(draftKey) : null))
  const baselineCover = useRef(initialCover)

  const watched = useWatch({ control })
  const dirty = formState.isDirty || !sameCover(cover, baselineCover.current) || queue.length > 0
  const { dialog, release } = useUnsavedGuard(dirty)

  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange])

  // Autosave a draft of a NEW book while typing.
  useEffect(() => {
    if (!draftKey || !formState.isDirty) return
    const timer = setTimeout(() => saveDraft(draftKey, form.getValues()), 600)
    return () => clearTimeout(timer)
  }, [draftKey, watched, formState.isDirty, form])

  const openSections = useCallback((ids: SectionId[]) => setOpen((current) => [...new Set([...current, ...ids])]), [])

  const applyServerErrors = useCallback(
    (error: unknown) => {
      const fields = fieldErrorsFromApi(error)
      const keys = Object.keys(fields) as (keyof BookFormValues)[]
      for (const key of keys) setError(key, { type: "server", message: fields[key] })
      if (keys.length > 0) {
        openSections([...new Set(keys.map((k) => SECTION_OF[k]))])
        setTimeout(() => setFocus(keys[0]), 50)
        setFailure("Some fields need attention. The problems are marked below.")
      } else setFailure(isApiError(error) ? error.message : "The book could not be saved. Try again.")
    },
    [openSections, setError, setFocus],
  )

  const submit = handleSubmit(
    async (values) => {
      setFailure(null)
      setPending(true)
      try {
        await onSubmit({ values, cover, files: queue })
        release()
        if (draftKey) clearDraft(draftKey)
      } catch (error) {
        applyServerErrors(error)
      } finally {
        setPending(false)
      }
    },
    (errors) => {
      const sections = sectionsWithErrors(errors)
      openSections(sections)
      const first = Object.keys(errors)[0] as keyof BookFormValues
      setFailure("Some fields need attention. The problems are marked below.")
      setTimeout(() => setFocus(first), 50)
    },
  )

  const items = useMemo(() => (mode === "edit" ? (["general", "collector", "live", "cover", "files", "dimensions"] as SectionId[]) : (["general", "collector", "cover", "files", "dimensions"] as SectionId[])), [mode])

  const body: Record<SectionId, ReactNode> = {
    general: <GeneralSection onLookupBarcode={mode === "create" ? onLookupBarcode : undefined} />,
    collector: <CollectorSection />,
    live: <LiveSection book={book} />,
    cover: <CoverField value={cover} onChange={setCover} title={watched.title ?? ""} authors={(watched.authors as string[] | undefined) ?? []} />,
    files: <FilesSection bookId={book?.id} existing={book?.files} queue={queue} onQueueChange={setQueue} />,
    dimensions: <DimensionsSection />,
  }

  return (
    <FormProvider {...form}>
      <ProvenanceProvider value={provenance ?? {}}>
        <form onSubmit={submit} noValidate aria-label={mode === "create" ? "New book" : "Edit book"} className="space-y-5">
          {draft && (
            <DraftBanner
              draft={draft}
              onRestore={() => {
                reset(draft.values, { keepDefaultValues: true })
                form.trigger()
                setDraft(null)
              }}
              onDiscard={() => {
                if (draftKey) clearDraft(draftKey)
                setDraft(null)
              }}
            />
          )}
          {failure && (
            <div role="alert" className="flex items-start gap-3 border border-destructive/50 bg-destructive/5 px-4 py-3 text-sm text-destructive">
              <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              {failure}
            </div>
          )}
          <Accordion multiple value={open} onValueChange={(v) => setOpen(v as string[])} className="border-y border-border">
            {items.map((id) => (
              <AccordionItem key={id} value={id} data-section={id} className="border-border">
                <AccordionTrigger className="items-center gap-3 px-1 py-4 text-left hover:no-underline touch:min-h-14">
                  <span>
                    <span className="block font-display text-lg font-medium">{SECTION_TITLES[id].title}</span>
                    <span className="block text-xs font-normal text-muted-foreground">{SECTION_TITLES[id].hint}</span>
                  </span>
                </AccordionTrigger>
                <AccordionContent className="px-1 pt-1 pb-6">{body[id]}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
          {footer}
          <div className="safe-px sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 -mx-4 flex items-center gap-3 border-t border-rule-strong bg-card/95 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 md:bottom-0 lg:-mx-8 lg:px-8">
            <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground" role="status" aria-live="polite">
              {saving ?? (dirty ? "Unsaved changes" : hasContent(form.getValues()) ? "No changes yet" : "")}
            </p>
            <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" size="lg" variant="brass" disabled={pending || (mode === "edit" && !dirty)} className="min-w-32 touch:h-12">
              {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {submitLabel ?? (mode === "create" ? "Add to library" : "Save changes")}
            </Button>
          </div>
        </form>
        {dialog}
      </ProvenanceProvider>
    </FormProvider>
  )
}
