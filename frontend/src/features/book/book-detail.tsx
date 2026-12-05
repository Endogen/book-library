"use client"

import { useRouter } from "next/navigation"
import { useRef, type ReactNode } from "react"
import { EmptyState } from "@/components/codex/EmptyState"
import { PageShell } from "@/components/codex/PageShell"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth, useBook } from "@/lib/api/hooks"
import type { Book } from "@/lib/api/schemas"
import { SECTION_LABEL, planSections, type SectionId } from "./lib/sections"
import { AnchorNav } from "./detail/anchor-nav"
import { DetailHero } from "./detail/hero"
import { MiniHeader, useScrolledPast } from "./detail/mini-header"
import { AboutSection } from "./detail/sections/about"
import { CollectorSection } from "./detail/sections/collector"
import { FactsSection } from "./detail/sections/facts"
import { FilesSection } from "./detail/sections/files"
import { LendingSection } from "./detail/sections/lending"
import { MarketSection, RefreshButton } from "./detail/sections/market"
import { QuotesSection } from "./detail/sections/quotes"
import { ReadingSection } from "./detail/sections/reading"
import { RelatedSection } from "./detail/sections/related"
import { SectionFrame } from "./detail/section-frame"
import { useRelated, type Related } from "./detail/use-related"
import "./detail/detail.css"

const EYEBROW: Record<SectionId, string> = {
  about: "The book",
  facts: "The ledger",
  reading: "The reading log",
  quotes: "Passages",
  collector: "This copy",
  lending: "Whereabouts",
  market: "Value",
  files: "Read it here",
  related: "Keep browsing",
}

/** Sections that are open when the page lands on a phone; the rest start folded. */
const OPEN_ON_PHONES = new Set<SectionId>(["about", "files"])

/** On a phone: the first section, the ones above, and whatever is going on right now (a read, a loan). */
function opensOnPhones(id: SectionId, index: number, book: Book): boolean {
  if (index === 0 || OPEN_ON_PHONES.has(id)) return true
  return (id === "reading" && book.read_status === "reading") || (id === "lending" && book.lent_to !== null)
}

function sectionBody(id: SectionId, book: Book, related: Related): ReactNode {
  switch (id) {
    case "about":
      return <AboutSection book={book} siblings={related.siblings} />
    case "facts":
      return <FactsSection book={book} />
    case "reading":
      return <ReadingSection book={book} />
    case "quotes":
      return <QuotesSection book={book} />
    case "lending":
      return <LendingSection book={book} />
    case "collector":
      return <CollectorSection book={book} />
    case "market":
      return <MarketSection book={book} />
    case "files":
      return <FilesSection book={book} />
    case "related":
      return <RelatedSection groups={related.groups} />
  }
}

function DetailSkeleton() {
  return (
    <PageShell>
      <div className="grid gap-10 md:grid-cols-[18rem_1fr]" aria-busy="true" aria-label="Loading book">
        <Skeleton className="mx-auto aspect-[2/3] w-52 md:w-full" />
        <div className="space-y-4 pt-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-16 w-4/5" />
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    </PageShell>
  )
}

function DetailBody({ book }: { book: Book }) {
  const router = useRouter()
  const { authenticated } = useAuth()
  const related = useRelated(book)
  const heroRef = useRef<HTMLElement>(null)
  const scrolled = useScrolledPast(heroRef)
  const plan = planSections(book, { authenticated, hasRelated: related.groups.length > 0 })
  return (
    <article data-book-detail className="pb-16">
      <DetailHero book={book} heroRef={heroRef} onDeleted={() => router.push("/")} />
      <MiniHeader book={book} show={scrolled} />
      <div className="mx-auto grid max-w-6xl gap-x-14 px-4 pt-10 sm:px-6 lg:grid-cols-[10rem_minmax(0,1fr)] lg:px-8 print:block">
        <aside>
          <AnchorNav ids={plan} />
        </aside>
        <div className="min-w-0 space-y-14 sm:space-y-16">
          {plan.map((id, i) => (
            <SectionFrame key={id} id={id} title={SECTION_LABEL[id]} eyebrow={EYEBROW[id]} openOnPhones={opensOnPhones(id, i, book)} actions={id === "market" && book.live_price !== null ? <RefreshButton bookId={book.id} /> : undefined}>
              {sectionBody(id, book, related)}
            </SectionFrame>
          ))}
        </div>
      </div>
    </article>
  )
}

/** The immersive page at /books/[id]. */
export function BookDetail({ id }: { id: string }) {
  const { data, isPending, isError, error, refetch } = useBook(id)
  if (isPending) return <DetailSkeleton />
  if (isError || !data)
    return (
      <PageShell width="prose">
        <EmptyState role="alert" title="Could not open this book" description={error?.message} action={<Button onClick={() => refetch()}>Try again</Button>} />
      </PageShell>
    )
  return <DetailBody book={data} />
}
