"use client"

import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { PageShell } from "@/components/codex/PageShell"
import { buttonVariants } from "@/components/ui/button"
import { BookPreview } from "./book-preview"

/**
 * PLACEHOLDER (wave 1) for the immersive detail page at /books/[id]: it simply
 * inlines the preview. WAVE 2 replaces the body with sections (general, collector, live, files).
 */
export function BookDetail({ id }: { id: string }) {
  return (
    <PageShell width="prose">
      <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm", className: "mb-6 -ml-2" })}>
        <ArrowLeft aria-hidden="true" /> Collection
      </Link>
      <BookPreview bookId={id} />
    </PageShell>
  )
}
