"use client"

import { useSearchParams } from "next/navigation"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { useTakeSharedImage } from "@/hooks/use-take-shared-image"
import { SHARED_PARAM } from "@/lib/shared-image"
import { sizeProblem } from "@/lib/upload"
import { coverFileProblem, fileCover, type CoverState } from "./cover"

/** Drops `?shared=` from the address once the picture is taken, so a reload does not look for it again. */
function forgetSharedParam() {
  const url = new URL(window.location.href)
  url.searchParams.delete(SHARED_PARAM)
  window.history.replaceState(null, "", `${url.pathname}${url.search}`)
}

/**
 * The edit page's side of a share: opened with `?shared=1` (the chooser's "Use as the cover of a book I own", see
 * `lib/shared-image.ts`), it takes the shared picture as the book's new cover, unsaved until Save. `waiting` is true
 * until the picture is taken, so the form opens with it; `cover` is null without a (usable) picture.
 */
export function useSharedCover(): { waiting: boolean; cover: CoverState | null } {
  const shared = useSearchParams().get(SHARED_PARAM)
  const [taken, setTaken] = useState<{ file: File | null } | null>(null)
  useTakeSharedImage(shared, (file) => {
    const problem = file ? (coverFileProblem(file) ?? sizeProblem(file)) : "The shared picture is not here any more (it was used already). Share it again."
    if (problem) toast.error(problem)
    setTaken({ file: problem ? null : file })
    forgetSharedParam()
  })
  const file = taken?.file ?? null
  const cover = useMemo(() => (file ? fileCover(file, file.name) : null), [file])
  return { waiting: shared !== null && taken === null, cover }
}
