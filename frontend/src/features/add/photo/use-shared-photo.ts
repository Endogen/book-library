"use client"

import { useTakeSharedImage } from "@/hooks/use-take-shared-image"
import { photoProblem } from "./capture-step"

const NO_PICTURE = "That share carried no picture. Choose one here, or share a JPG, PNG or WebP image."
const GONE = "The shared picture is not here any more (it was opened already). Share it again, or choose it here."

/** What the flow does with a share: start with the picture, or say why there is none. */
interface SharedPhotoHandlers {
  onPhoto: (file: File) => void
  onProblem: (message: string) => void
}

function settle(file: File | null, shared: string, { onPhoto, onProblem }: SharedPhotoHandlers) {
  if (!file) return onProblem(shared === "none" ? NO_PICTURE : GONE)
  const problem = photoProblem(file)
  if (problem) onProblem(problem)
  else onPhoto(file)
}

/** The photo page's side of a share: `shared` is the page's `?shared=`, set by the chooser's "Add a book from this photo". */
export function useSharedPhoto(shared: string | null, handlers: SharedPhotoHandlers) {
  useTakeSharedImage(shared, (file, value) => settle(file, value, handlers))
}
