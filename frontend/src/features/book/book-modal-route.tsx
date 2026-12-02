"use client"

import { useRouter } from "next/navigation"
import { BookPreview, PreviewModal } from "./book-preview"

/** The intercepted-route modal: closing goes back to whatever page opened it. */
export function BookModalRoute({ id }: { id: string }) {
  const router = useRouter()
  return (
    <PreviewModal onClose={() => router.back()} label="Book preview">
      <BookPreview bookId={id} />
    </PreviewModal>
  )
}
