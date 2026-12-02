"use client"

import Link from "next/link"
import { BookCover } from "@/components/codex/BookCover"
import type { RelatedGroup } from "../../lib/related"

/** Shelves of neighbouring books: covers you can scroll sideways, one shelf per reason. */
export function RelatedSection({ groups }: { groups: readonly RelatedGroup[] }) {
  return (
    <div className="space-y-8">
      {groups.map((group) => (
        <div key={group.kind}>
          <h3 className="eyebrow mb-3">{group.title}</h3>
          <ul className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0" aria-label={group.title}>
            {group.books.map((b) => (
              <li key={b.id} className="w-28 shrink-0 snap-start sm:w-32">
                <Link href={`/books/${b.id}`} className="group block outline-none focus-visible:ring-2 focus-visible:ring-ring/70" title={b.title}>
                  <BookCover book={b} alt="" sizes="128px" className="transition-transform duration-200 group-hover:-translate-y-1.5 group-focus-visible:-translate-y-1.5" />
                  <span className="mt-2 line-clamp-2 block font-display text-sm leading-snug font-medium">{b.title}</span>
                  {b.authors[0] && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{b.authors[0]}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
