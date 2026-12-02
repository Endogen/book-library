"use client"

import { BookOpen } from "lucide-react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback } from "react"
import { Button } from "@/components/ui/button"
import { useHydrated } from "@/hooks/use-hydrated"
import { useBook } from "@/lib/api/hooks"
import type { Book, BookFileMeta } from "@/lib/api/schemas"
import { formatBytes } from "@/lib/format"
import { DEFAULT_PREFS } from "./engine/prefs"
import { ReaderFrame } from "./reader-frame"
import { ReaderShell } from "./reader-shell"
import { NoDigitalCopy } from "./reader-states"
import { isReadableKind } from "./sources/open"
import { readerStore } from "./storage"

/** Which file to open: `?file=`, else the one read last, else the only readable one; null means "ask". */
export function pickFile(files: readonly BookFileMeta[], requested: string | null, remembered: string | null): BookFileMeta | null {
  const byId = (id: string | null) => files.find((f) => f.id === id) ?? null
  const readable = files.filter((f) => isReadableKind(f.kind))
  return byId(requested) ?? byId(remembered) ?? (readable.length === 1 ? readable[0] : files.length === 1 ? files[0] : null)
}

function Chooser({ book, onPick }: { book: Book; onPick: (id: string) => void }) {
  return (
    <div className="absolute inset-0 grid place-items-center overflow-y-auto p-4">
      <div className="rd-paper w-full max-w-md border border-[var(--rd-rule)] p-6 shadow-float">
        <p className="eyebrow mb-2 text-[var(--rd-muted)]">Choose a copy</p>
        <h1 className="font-display text-2xl leading-tight font-medium">{book.title}</h1>
        <p className="mt-1 text-sm text-[var(--rd-muted)]">This book has several digital copies. Which one would you like to open?</p>
        <ul className="mt-4 divide-y divide-[var(--rd-rule)] border-y border-[var(--rd-rule)]">
          {book.files.map((f) => (
            <li key={f.id}>
              <button type="button" onClick={() => onPick(f.id)} className="flex min-h-14 w-full items-center gap-3 px-1 py-2 text-left transition-colors hover:bg-[color-mix(in_oklab,var(--rd-ink)_7%,transparent)] focus-visible:ring-2 focus-visible:ring-[var(--rd-accent)] outline-none">
                <span className="w-11 shrink-0 text-xs font-semibold tracking-wider text-[var(--rd-accent)] uppercase">{f.kind}</span>
                <span className="min-w-0 flex-1 truncate text-sm">{f.filename}</span>
                <span className="numeric text-xs text-[var(--rd-muted)]">{formatBytes(f.size_bytes)}</span>
                <BookOpen className="size-4 text-[var(--rd-muted)]" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/** `/books/[id]/read`: loads the book, picks a file and hands it to the reader. */
export function ReaderPage({ id }: { id: string }) {
  const hydrated = useHydrated()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const { data: book, isError, error, refetch } = useBook(id)
  const choose = useCallback(
    (fileId: string) => {
      readerStore.saveLastFile(id, fileId)
      router.replace(`${pathname}?file=${encodeURIComponent(fileId)}`, { scroll: false })
    },
    [id, pathname, router],
  )
  const frame = (children: React.ReactNode) => (
    <ReaderFrame prefs={DEFAULT_PREFS} label="Reader">
      {children}
    </ReaderFrame>
  )
  if (isError)
    return frame(
      <div className="absolute inset-0 grid place-items-center p-4 text-center" role="alert">
        <div>
          <p className="font-display text-xl">This book could not be opened.</p>
          <p className="mt-1 text-sm text-[var(--rd-muted)]">{error.message}</p>
          <Button className="mt-4" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      </div>,
    )
  if (!hydrated || !book) return frame(<div className="absolute inset-0 grid place-items-center text-sm text-[var(--rd-muted)]" role="status">Opening the book…</div>)
  if (book.files.length === 0) return frame(<NoDigitalCopy book={book} />)
  const file = pickFile(book.files, params.get("file"), readerStore.loadLastFile(id))
  if (!file) return frame(<Chooser book={book} onPick={choose} />)
  return <ReaderShell book={book} file={file} files={book.files} onFile={choose} />
}

