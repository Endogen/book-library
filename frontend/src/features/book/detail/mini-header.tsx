"use client"

import { ScrollText } from "lucide-react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { useEffect, useState, type RefObject } from "react"
import { BookCover } from "@/components/codex/BookCover"
import { buttonVariants } from "@/components/ui/button"
import type { Book } from "@/lib/api/schemas"
import { isReadable } from "../lib/sections"
import { withBase } from "@/lib/base-path"

/** True while the element is scrolled out of view above the viewport. */
export function useScrolledPast(ref: RefObject<HTMLElement | null>): boolean {
  const [past, setPast] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === "undefined") return
    const io = new IntersectionObserver(([entry]) => setPast(!entry.isIntersecting && entry.boundingClientRect.bottom < 0), { rootMargin: "-56px 0px 0px 0px" })
    io.observe(el)
    return () => io.disconnect()
  }, [ref])
  return past
}

/** A slim bar under the app header that keeps the book's name and main action in reach once the hero has scrolled away. */
export function MiniHeader({ book, show }: { book: Book; show: boolean }) {
  const reduced = useReducedMotion()
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: -12 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-30 border-b border-border bg-background/92 backdrop-blur-md print:hidden"
          data-testid="mini-header"
        >
          <div className="mx-auto flex h-12 max-w-6xl items-center gap-3 px-4 sm:px-6 lg:px-8">
            <BookCover book={book} alt="" elevation="none" sizes="32px" className="w-7 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-base leading-tight font-medium">{book.title}</p>
              {book.authors[0] && <p className="truncate text-xs text-muted-foreground">{book.authors.join(", ")}</p>}
            </div>
            {isReadable(book) && (
              <a href={withBase(`/books/${book.id}/read`)} className={buttonVariants({ variant: "brass", size: "sm" })}>
                <ScrollText aria-hidden="true" /> Read
              </a>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
