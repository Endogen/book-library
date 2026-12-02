"use client"

import { useCallback, useEffect, useState } from "react"
import type { UseFormReturn } from "react-hook-form"
import { isApiError } from "@/lib/api/errors"
import { clearDraft, loadDraft, saveDraft, type Draft } from "./draft"
import { SECTION_OF, fieldErrorsFromApi, type BookFormValues } from "./model"
import type { SectionId } from "./form-parts"

export interface Failure {
  message: string
  /** The session ended: offer to sign in again instead of "try again". */
  unauthorized: boolean
  /** The book that already has this barcode (409), so the banner can link to it. */
  existingId?: string
}

const NEEDS_ATTENTION: Failure = { message: "Some fields need attention. The problems are marked below.", unauthorized: false }

export function failureOf(error: unknown): Failure {
  if (isApiError(error) && error.code === "barcode_exists") {
    const id = String(error.details?.book_id ?? "")
    return { message: "You already own a book with this barcode. Remove the barcode to save a second copy.", unauthorized: false, existingId: id || undefined }
  }
  if (isApiError(error)) return { message: error.message, unauthorized: error.status === 401 }
  return { message: "The book could not be saved. Try again.", unauthorized: false }
}

const sectionsOf = (keys: (keyof BookFormValues)[]): SectionId[] => [...new Set(keys.map((k) => SECTION_OF[k]))]

interface FlowOptions {
  form: UseFormReturn<BookFormValues>
  openSections: (ids: SectionId[]) => void
  /** Runs the save. Resolves when the book is stored. */
  save: (values: BookFormValues) => Promise<void>
  /** Called after a successful save, before the draft is cleared. */
  onSaved: () => void
  draftKey?: string
}

/** Submit handling: client validation, server (422) field errors, session expiry and pending state. */
export function useFormSubmit({ form, openSections, save, onSaved, draftKey }: FlowOptions) {
  const { handleSubmit, setError, setFocus } = form
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Failure | null>(null)

  const showFieldErrors = useCallback(
    (keys: (keyof BookFormValues)[]) => {
      openSections(sectionsOf(keys))
      setFailure(NEEDS_ATTENTION)
      setTimeout(() => setFocus(keys[0]), 50)
    },
    [openSections, setFocus],
  )

  const onServerError = useCallback(
    (error: unknown) => {
      const fields = fieldErrorsFromApi(error)
      const keys = Object.keys(fields) as (keyof BookFormValues)[]
      for (const key of keys) setError(key, { type: "server", message: fields[key] })
      if (keys.length > 0) showFieldErrors(keys)
      else setFailure(failureOf(error))
    },
    [setError, showFieldErrors],
  )

  const submit = handleSubmit(
    async (values) => {
      setFailure(null)
      setPending(true)
      try {
        await save(values)
        onSaved()
        if (draftKey) clearDraft(draftKey)
      } catch (error) {
        onServerError(error)
      } finally {
        setPending(false)
      }
    },
    (errors) => showFieldErrors(Object.keys(errors) as (keyof BookFormValues)[]),
  )

  return { submit, pending, failure, clearFailure: () => setFailure(null) }
}

/** Autosaved draft of a NEW book (localStorage), with restore and discard. */
export function useFormDraft(form: UseFormReturn<BookFormValues>, draftKey: string | undefined, watched: unknown) {
  const [draft, setDraft] = useState<Draft | null>(() => (draftKey ? loadDraft(draftKey) : null))
  const { isDirty } = form.formState

  useEffect(() => {
    if (!draftKey || !isDirty) return
    const timer = setTimeout(() => saveDraft(draftKey, form.getValues()), 600)
    return () => clearTimeout(timer)
  }, [draftKey, watched, isDirty, form])

  const restore = () => {
    if (!draft) return
    form.reset(draft.values, { keepDefaultValues: true })
    void form.trigger()
    setDraft(null)
  }
  const discard = () => {
    if (draftKey) clearDraft(draftKey)
    setDraft(null)
  }
  return { draft, restore, discard }
}
