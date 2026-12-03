"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { createContext, useCallback, useContext } from "react"
import { withBase } from "@/lib/base-path"

/** The query parameter that opens a book's preview over a page (`/?book=<id>`). */
export const PREVIEW_PARAM = "book"

/** The host (dialog, drawer or intercepted route) tells the preview how to close itself. */
export const PreviewCloseContext = createContext<(() => void) | null>(null)

/** Moves the open preview to another book without adding history entries; closing still goes back to the page below. */
export function usePreviewNav() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const hostClose = useContext(PreviewCloseContext)
  const goTo = useCallback(
    (id: string) => {
      if (pathname.startsWith("/books/")) return router.replace(`/books/${encodeURIComponent(id)}`, { scroll: false })
      const next = new URLSearchParams(params.toString())
      next.set(PREVIEW_PARAM, id)
      router.replace(`${pathname}?${next.toString()}`, { scroll: false })
    },
    [pathname, params, router],
  )
  const close = useCallback(() => (hostClose ? hostClose() : router.push("/")), [hostClose, router])
  return { goTo, close }
}

/** URL that opens the preview of a book on the collection (what "Copy link" shares). */
export const previewUrl = (origin: string, id: string) => `${origin}${withBase("/")}?${PREVIEW_PARAM}=${encodeURIComponent(id)}`
