"use client"

import { Download, FileQuestion, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"
import { BookCover } from "@/components/codex/BookCover"
import type { Book, BookFileMeta } from "@/lib/api/schemas"
import { fileUrl } from "./sources/open"

/** A closed cloth book breathing gently while the document loads or is typeset. */
export function LoadingBook({ book, caption = "Opening the book…" }: { book: Book; caption?: string }) {
  return (
    <div className="absolute inset-0 grid place-items-center" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-5">
        <div className="relative w-36 animate-pulse shadow-float sm:w-44" style={{ animationDuration: "2.2s" }}>
          <BookCover book={book} alt="" elevation="lifted" priority />
        </div>
        <p className="text-sm tracking-wide text-[var(--rd-muted)]">{caption}</p>
      </div>
    </div>
  )
}

function Card({ icon, title, children, actions }: { icon: ReactNode; title: string; children: ReactNode; actions: ReactNode }) {
  return (
    <div className="absolute inset-0 grid place-items-center p-4">
      <div className="rd-paper relative w-full max-w-md border border-[var(--rd-rule)] p-6 shadow-float" style={{ clipPath: "polygon(0 0, calc(100% - 22px) 0, 100% 22px, 100% 100%, 0 100%)" }}>
        <div className="mb-3 text-[var(--rd-accent)]">{icon}</div>
        <h1 className="font-display text-2xl leading-tight font-medium">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--rd-muted)]">{children}</p>
        <div className="mt-5 flex flex-wrap gap-2">{actions}</div>
      </div>
    </div>
  )
}

const LINK = "inline-flex h-11 items-center gap-2 border border-[var(--rd-ink)]/30 px-4 text-sm font-medium transition-colors hover:bg-[color-mix(in_oklab,var(--rd-ink)_9%,transparent)] focus-visible:ring-2 focus-visible:ring-[var(--rd-accent)] outline-none"
const PRIMARY = "inline-flex h-11 items-center gap-2 bg-[var(--rd-accent)] px-4 text-sm font-medium text-[var(--rd-page)] transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--rd-ink)] outline-none"

/** Graceful end of the road: formats the reader cannot open, or files that fail to load. */
export function ReaderMessage({ book, file, kind, message }: { book: Book; file: BookFileMeta; kind: "unsupported" | "error"; message: string }) {
  const back = (
    <a href={`/books/${book.id}`} className={LINK}>
      Back to the book
    </a>
  )
  const download = (
    <a href={fileUrl(file.id, true)} download={file.filename} className={PRIMARY}>
      <Download className="size-4" aria-hidden="true" /> Download {file.filename}
    </a>
  )
  if (kind === "unsupported")
    return (
      <Card icon={<FileQuestion className="size-8" strokeWidth={1.3} aria-hidden="true" />} title="This copy opens elsewhere" actions={<>{download}{back}</>}>
        {message} Download it and open it with an app that handles .{file.kind} files.
      </Card>
    )
  return (
    <Card icon={<TriangleAlert className="size-8" strokeWidth={1.3} aria-hidden="true" />} title="The book would not open" actions={<>{download}{back}</>}>
      {message}
    </Card>
  )
}

export function NoDigitalCopy({ book }: { book: Book }) {
  return (
    <Card
      icon={<FileQuestion className="size-8" strokeWidth={1.3} aria-hidden="true" />}
      title="No digital copy"
      actions={
        <a href={`/books/${book.id}`} className={PRIMARY}>
          Back to the book
        </a>
      }
    >
      “{book.title}” has no file attached yet, so there is nothing to read online.
    </Card>
  )
}
