/** Types the form's files share, kept apart so that the parts (`form-parts.tsx`) and the flow (`use-form-flow.ts`) need not import each other. */

export type SectionId = "general" | "collector" | "live" | "cover" | "files" | "dimensions"

export interface Failure {
  message: string
  /** The session ended: offer to sign in again instead of "try again". */
  unauthorized: boolean
  /** The book that already has this barcode (409), so the banner can link to it. */
  existingId?: string
}
