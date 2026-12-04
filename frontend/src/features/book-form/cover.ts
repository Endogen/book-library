import { imageSrc } from "@/lib/book-visuals"

/** What the form will do with the cover when saved. */
export type CoverState =
  | { kind: "none" }
  | { kind: "existing"; imageId: string }
  | { kind: "remote"; url: string; provider?: string }
  /** `borrowed`: the preview URL belongs to the caller (who revokes it), so `releaseCover` leaves it alone. */
  | { kind: "file"; blob: Blob; previewUrl: string; name: string; borrowed?: boolean }

export const NO_COVER: CoverState = { kind: "none" }

export const existingCover = (imageId: string | null | undefined): CoverState => (imageId ? { kind: "existing", imageId } : NO_COVER)

export const remoteCover = (url: string, provider?: string): CoverState => ({ kind: "remote", url, provider })

/** A file cover. Pass `previewUrl` when the caller already holds an object URL for `blob` (and owns its lifetime). */
export function fileCover(blob: Blob, name = "cover.jpg", previewUrl?: string): CoverState {
  if (previewUrl) return { kind: "file", blob, previewUrl, name, borrowed: true }
  return { kind: "file", blob, previewUrl: URL.createObjectURL(blob), name }
}

export function coverPreview(cover: CoverState, width = 480): string | null {
  switch (cover.kind) {
    case "existing":
      return imageSrc(cover.imageId, width)
    case "remote":
      return cover.url
    case "file":
      return cover.previewUrl
    default:
      return null
  }
}

/** Frees the object URL of a replaced file cover. */
export function releaseCover(cover: CoverState): void {
  if (cover.kind === "file" && !cover.borrowed) URL.revokeObjectURL(cover.previewUrl)
}

export function sameCover(a: CoverState, b: CoverState): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === "existing" && b.kind === "existing") return a.imageId === b.imageId
  if (a.kind === "remote" && b.kind === "remote") return a.url === b.url
  if (a.kind === "file" && b.kind === "file") return a.blob === b.blob
  return true
}

const ACCEPTED = /^image\/(jpeg|png|webp|gif|avif)$/

/** Returns an owner-friendly problem for a dropped/picked file, or null when it can be used as a cover. */
export function coverFileProblem(file: File): string | null {
  if (!ACCEPTED.test(file.type)) return `${file.name || "That file"} is not a picture the library can use (JPEG, PNG, WebP, GIF or AVIF).`
  return null
}

/** True for something that looks like an http(s) URL. */
export function isHttpUrl(text: string): boolean {
  try {
    const url = new URL(text.trim())
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}
