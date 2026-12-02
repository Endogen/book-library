"use client"

import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { BookCover } from "@/components/codex"
import { buttonVariants, Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useAnalyticsBooks } from "@/lib/api/analytics"
import type { BookSummary } from "@/lib/api/schemas"
import { drilldownHref } from "@/lib/filters/group"
import { cn } from "@/lib/utils"
import { scopeFilter, type DrillScope } from "../model/drill"
import type { BookListRequest } from "../widgets/host"

const PAGE = 20

/** Link into the collection for a scope; the date range is carried when the collection URL can express it. */
export function collectionHrefFor(scope: DrillScope): { href: string | null; rangeDropped: boolean } {
  const full = drilldownHref(scopeFilter(scope))
  if (full) return { href: full, rangeDropped: false }
  return { href: drilldownHref(scope.filter), rangeDropped: scope.dateRange !== null }
}

function BookRow({ book }: { book: BookSummary }) {
  const year = book.published_date?.slice(0, 4)
  return (
    <li>
      <Link href={`/books/${book.id}`} className="flex min-h-16 items-center gap-3 px-1 py-1.5 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring touch:min-h-18">
        <span className="block h-14 w-10 shrink-0">
          <BookCover book={book} alt="" sizes="40px" elevation="none" className="h-full w-full" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-display text-sm font-medium">{book.title}</span>
          <span className="block truncate text-xs text-muted-foreground">{[book.authors.join(", "), year].filter(Boolean).join(" · ")}</span>
        </span>
      </Link>
    </li>
  )
}

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null
  return (
    <div className="flex items-center justify-between text-xs text-muted-foreground">
      <Button variant="ghost" size="sm" disabled={page === 0} onClick={() => onPage(page - 1)}>
        <ChevronLeft aria-hidden="true" /> Previous
      </Button>
      <span className="numeric">
        Page {page + 1} of {pages}
      </span>
      <Button variant="ghost" size="sm" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
        Next <ChevronRight aria-hidden="true" />
      </Button>
    </div>
  )
}

type BookPage = NonNullable<ReturnType<typeof useAnalyticsBooks>["data"]>

function BookList({ data, isPending, isError, isFetching }: { data: BookPage | undefined; isPending: boolean; isError: boolean; isFetching: boolean }) {
  return (
    <div className={cn("min-h-0 flex-1 overflow-y-auto px-3", isFetching && "opacity-70")} aria-busy={isFetching}>
      {isPending && <div className="h-40 animate-pulse bg-muted/60" aria-hidden="true" />}
      {isError && (
        <p role="alert" className="p-3 text-sm text-oxblood">
          The books could not be loaded.
        </p>
      )}
      {data && data.items.length === 0 && <p className="p-3 text-sm text-muted-foreground">No books match this selection.</p>}
      {data && (
        <ul className="divide-y divide-border/70" aria-label="Books">
          {data.items.map((b) => (
            <BookRow key={b.id} book={b} />
          ))}
        </ul>
      )}
    </div>
  )
}

function CollectionLink({ scope }: { scope: DrillScope }) {
  const { href, rangeDropped } = collectionHrefFor(scope)
  if (!href) return <p className="text-xs text-muted-foreground">This selection cannot be opened in the collection view.</p>
  return (
    <>
      <Link href={href} className={buttonVariants({ variant: "outline" })}>
        Open in collection <ArrowUpRight aria-hidden="true" />
      </Link>
      {rangeDropped && <p className="text-xs text-muted-foreground">The collection link does not carry the date range.</p>}
    </>
  )
}

function Books({ request }: { request: BookListRequest }) {
  const [page, setPage] = useState(0)
  const { scope } = request
  const q = useAnalyticsBooks({ filter: scope.filter, date_range: scope.dateRange, date_field: scope.dateField }, { limit: PAGE, offset: page * PAGE })
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE)) : 1
  return (
    <>
      <SheetHeader>
        <SheetTitle className="font-display">{request.title}</SheetTitle>
        <SheetDescription>{q.data ? `${q.data.total} ${q.data.total === 1 ? "book" : "books"}` : "Loading books…"}</SheetDescription>
      </SheetHeader>
      <BookList data={q.data} isPending={q.isPending} isError={q.isError} isFetching={q.isFetching} />
      <SheetFooter className="gap-2 border-t border-border">
        <Pager page={page} pages={pages} onPage={setPage} />
        <CollectionLink scope={scope} />
      </SheetFooter>
    </>
  )
}

/** Side sheet listing the books behind a number or a chart mark. */
export function DrillSheet({ request, onClose }: { request: BookListRequest | null; onClose: () => void }) {
  return (
    <Sheet open={request !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="gap-3 data-[side=right]:w-full data-[side=right]:sm:max-w-md" aria-label="Books behind this number">
        {request && <Books key={JSON.stringify(request.scope)} request={request} />}
      </SheetContent>
    </Sheet>
  )
}
