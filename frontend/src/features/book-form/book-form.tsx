"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { useCallback, useEffect, useState, type ReactNode } from "react"
import { FormProvider, useForm, useWatch } from "react-hook-form"
import type { Book } from "@/lib/api/schemas/book"
import { CoverField, type CoverChoice } from "./cover-field"
import { sameCover, type CoverState } from "./cover"
import { hasContent } from "./draft"
import { ProvenanceProvider } from "./fields"
import { FilesSection, type QueuedFile } from "./files-section"
import { ActionBar, DraftBanner, Sections, SubmitFailure, sectionsFor } from "./form-parts"
import { bookFormSchema, type BookFormValues } from "./model"
import { DimensionsSection } from "./dimensions-section"
import { CollectorSection, GeneralSection, LiveSection } from "./sections"
import type { SectionId } from "./types"
import { useFormDraft, useFormSubmit } from "./use-form-flow"
import { useUnsavedGuard } from "./use-unsaved-guard"

export interface BookFormSubmit {
  values: BookFormValues
  cover: CoverState
  files: QueuedFile[]
}

interface BookFormProps {
  mode: "create" | "edit"
  initialValues: BookFormValues
  initialCover: CoverState
  /**
   * A cover chosen before the form opened (a picture shared from another app, see `shared-cover.ts`): the form starts
   * with it, counts it as a change against `initialCover`, and opens the crop/rotate editor on it.
   */
  startCover?: CoverState | null
  /** Other ready-made covers to switch between (a photo just taken, a provider picture). Keep the array stable. */
  coverChoices?: CoverChoice[]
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
  /** Tells the parent whether there is unsaved work (drives the guard and the success hand-off). */
  onDirtyChange?: (dirty: boolean) => void
}

interface BodyProps {
  id: SectionId
  mode: "create" | "edit"
  book?: Book
  cover: CoverState
  onCover: (cover: CoverState) => void
  choices?: CoverChoice[]
  editCoverFirst: boolean
  queue: QueuedFile[]
  onQueue: (queue: QueuedFile[]) => void
  onUploading: (uploading: boolean) => void
  onLookupBarcode?: (code: string) => void
}

/** Content of each accordion section; lives inside the form so it can watch the title for the cover fallback. */
function SectionBody({ id, mode, book, cover, onCover, choices, editCoverFirst, queue, onQueue, onUploading, onLookupBarcode }: BodyProps) {
  const title = useWatch<BookFormValues, "title">({ name: "title" })
  const authors = useWatch<BookFormValues, "authors">({ name: "authors" })
  const bodies: Record<SectionId, ReactNode> = {
    general: <GeneralSection onLookupBarcode={mode === "create" ? onLookupBarcode : undefined} />,
    collector: <CollectorSection />,
    live: <LiveSection book={book} />,
    cover: <CoverField value={cover} onChange={onCover} title={title} authors={authors} choices={choices} startEditing={editCoverFirst} />,
    files: <FilesSection bookId={book?.id} existing={book?.files} queue={queue} onQueueChange={onQueue} onUploadingChange={onUploading} />,
    dimensions: <DimensionsSection />,
  }
  return bodies[id]
}

const submitLabelFor = (mode: "create" | "edit", custom?: string): string => custom ?? (mode === "create" ? "Add to library" : "Save changes")

function statusLine(mode: "create" | "edit", saving: string | null | undefined, dirty: boolean, filled: boolean, uploading: boolean): string {
  if (saving) return saving
  if (uploading) return "Uploading a digital copy…"
  if (dirty) return "Unsaved changes"
  if (mode === "edit") return "No changes yet"
  return filled ? "Ready to save" : ""
}

/** Save waits for a save in progress and for uploads; on the edit page it also needs something to save. */
const submitBlocked = (mode: "create" | "edit", pending: boolean, uploading: boolean, dirty: boolean): boolean => pending || uploading || (mode === "edit" && !dirty)

/** Shared by the add wizard and the edit page: sectioned, validated, guarded, mobile-first. */
export function BookForm(props: BookFormProps) {
  const { mode, initialValues, initialCover, startCover, coverChoices, book, onSubmit, onCancel, submitLabel, draftKey, provenance, onLookupBarcode, footer, defaultOpen = ["general"], saving, onDirtyChange } = props
  const form = useForm<BookFormValues>({ resolver: zodResolver(bookFormSchema), defaultValues: initialValues, mode: "onTouched" })
  const [open, setOpen] = useState<string[]>(defaultOpen)
  const [cover, setCover] = useState<CoverState>(startCover ?? initialCover)
  const [baselineCover] = useState(initialCover)
  const [queue, setQueue] = useState<QueuedFile[]>([])
  // An upload in flight (edit page) is not a form change, but leaving would kill it: the guard covers it and Save waits.
  const [uploading, setUploading] = useState(false)

  const watched = useWatch({ control: form.control })
  const dirty = form.formState.isDirty || !sameCover(cover, baselineCover) || queue.length > 0
  const { dialog, release } = useUnsavedGuard(dirty || uploading)
  const { draft, restore, discard } = useFormDraft(form, draftKey, watched)

  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange])

  const openSections = useCallback((ids: SectionId[]) => setOpen((current) => [...new Set([...current, ...ids])]), [])
  const { submit, pending, failure } = useFormSubmit({
    form,
    openSections,
    save: (values) => onSubmit({ values, cover, files: queue }),
    onSaved: release,
    draftKey,
  })

  return (
    <FormProvider {...form}>
      <ProvenanceProvider value={provenance ?? {}}>
        <form onSubmit={submit} noValidate aria-label={mode === "create" ? "New book" : "Edit book"} className="space-y-5">
          {draft && <DraftBanner draft={draft} onRestore={restore} onDiscard={discard} />}
          {failure && <SubmitFailure failure={failure} />}
          <Sections ids={sectionsFor(mode)} open={open} onOpenChange={setOpen} render={(id) => <SectionBody id={id} mode={mode} book={book} cover={cover} onCover={setCover} choices={coverChoices} editCoverFirst={!!startCover} queue={queue} onQueue={setQueue} onUploading={setUploading} onLookupBarcode={onLookupBarcode} />} />
          {footer}
          <ActionBar
            status={statusLine(mode, saving, dirty, hasContent(form.getValues()), uploading)}
            pending={pending}
            submitDisabled={submitBlocked(mode, pending, uploading, dirty)}
            submitLabel={submitLabelFor(mode, submitLabel)}
            onCancel={onCancel}
          />
        </form>
        {dialog}
      </ProvenanceProvider>
    </FormProvider>
  )
}
