"use client"

import { ArrowLeft } from "lucide-react"
import { motion, useReducedMotion } from "motion/react"
import Link from "next/link"
import type { Ref } from "react"
import { RarityBadge } from "@/components/codex/RarityBadge"
import { RatingStars } from "@/components/codex/RatingStars"
import { Badge } from "@/components/ui/badge"
import { buttonVariants } from "@/components/ui/button"
import { useAuth, useRateBook } from "@/lib/api/hooks"
import type { Book } from "@/lib/api/schemas"
import { imageSrc } from "@/lib/book-visuals"
import { formatCurrency } from "@/lib/format"
import { humanize } from "@/lib/filters/codec"
import { cn } from "@/lib/utils"
import { BookActions } from "../book-actions"
import { TiltCover } from "../tilt-cover"
import { CountUp } from "./count-up"
import { HeroReview } from "./review"

/** Soft light from the cover (or the spine colour when there is no picture) behind the hero, with paper grain. */
function HeroBackdrop({ book }: { book: Book }) {
  const spine = book.spine_color ?? "#6e1f2a"
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden print:hidden">
      {book.cover_image_id && (
        // eslint-disable-next-line @next/next/no-img-element -- tiny blurred thumbnail from the image route
        <img src={imageSrc(book.cover_image_id, 24)} alt="" className="absolute inset-0 size-full scale-150 object-cover opacity-50 blur-3xl saturate-150 dark:opacity-30" />
      )}
      <div className="absolute inset-0" style={{ backgroundImage: `radial-gradient(ellipse 60% 90% at 22% 40%, color-mix(in oklab, ${spine} 40%, transparent), transparent 70%), radial-gradient(ellipse 50% 70% at 90% 0%, color-mix(in oklab, var(--brass) 22%, transparent), transparent 70%)` }} />
      <div className="absolute inset-0 bg-gradient-to-b from-background/20 via-background/55 to-background" />
      <div className="absolute inset-0 opacity-60 mix-blend-multiply dark:opacity-40 dark:mix-blend-screen" style={{ backgroundImage: "var(--texture-noise)" }} />
    </div>
  )
}

/** Hairline with a lozenge in the middle and cut ends: the page's signature rule. */
export function Ornament({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 240 14" className={cn("h-3.5 w-48 text-brass-text", className)} fill="none" stroke="currentColor" strokeWidth="1">
      <path d="M0 7h104M136 7h104" strokeOpacity="0.7" />
      <path d="M104 7 112 1h16l8 6-8 6h-16z" />
      <path d="M116 7 120 3.5 124 7 120 10.5z" fill="currentColor" stroke="none" />
      <path d="M0 3v8M240 3v8" strokeOpacity="0.7" />
    </svg>
  )
}

function Authors({ authors }: { authors: readonly string[] }) {
  if (authors.length === 0) return null
  return (
    <p className="mt-3 text-base font-medium sm:text-lg">
      {authors.map((a, i) => (
        <span key={a}>
          {i > 0 && ", "}
          <Link href={`/?author=${encodeURIComponent(a)}`} className="underline decoration-brass/60 underline-offset-4 hover:decoration-current focus-visible:ring-2 focus-visible:ring-ring/70 outline-none">
            {a}
          </Link>
        </span>
      ))}
    </p>
  )
}

function Heading({ book }: { book: Book }) {
  return (
    <>
      <p className="eyebrow flex items-center gap-3">
        <span aria-hidden="true" className="inline-block size-1.5 rotate-45 bg-brass" />
        {book.series_name ? `${book.series_name}${book.series_index !== null ? ` · No. ${book.series_index}` : ""}` : "From the collection"}
      </p>
      <h1 className="mt-3 font-display text-display leading-[0.98] font-medium text-balance">{book.title}</h1>
      {book.subtitle && <p className="mt-3 font-display text-xl text-muted-foreground italic sm:text-2xl">{book.subtitle}</p>}
      <Ornament className="mt-5" />
      <Authors authors={book.authors} />
    </>
  )
}

function Labels({ book }: { book: Book }) {
  const flags = [book.rarity && <RarityBadge key="r" rarity={book.rarity} />, book.read_status && <Badge key="s" variant="outline">{humanize(book.read_status)}</Badge>, book.is_signed && <Badge key="sig" variant="brass">Signed</Badge>, book.is_first_edition && <Badge key="fe" variant="brass">First edition</Badge>, book.condition && <Badge key="c" variant="secondary">{humanize(book.condition)}</Badge>].filter(Boolean)
  return flags.length ? <div className="mt-4 flex flex-wrap items-center gap-2">{flags}</div> : null
}

/** The star rating: editable for the owner, a read-only picture for visitors. */
function Rating({ book }: { book: Book }) {
  const { authenticated } = useAuth()
  const rate = useRateBook(book.id)
  if (!authenticated && book.rating === null) return null
  return (
    <div className="mt-3 flex items-center gap-3">
      <RatingStars value={book.rating} size={20} showNumber onChange={authenticated ? (rating) => rate.mutate(rating) : undefined} onClear={authenticated ? () => rate.mutate(null) : undefined} />
      {authenticated && <span className="text-xs text-muted-foreground">{rate.isPending ? "Saving…" : rate.isError ? "Could not save" : book.rating === null ? "Tap to rate" : ""}</span>}
    </div>
  )
}

interface Stat {
  label: string
  node: React.ReactNode
}

function statsOf(book: Book): Stat[] {
  const stats: Stat[] = []
  if (book.page_count) stats.push({ label: "Pages", node: <CountUp value={book.page_count} /> })
  if (book.rating !== null) stats.push({ label: "Rating", node: <CountUp value={book.rating} decimals={1} /> })
  if (book.files.length) stats.push({ label: book.files.length === 1 ? "Digital copy" : "Digital copies", node: <CountUp value={book.files.length} /> })
  const price = book.live_price ?? book.buy_price
  if (price !== null) {
    const currency = book.live_price !== null ? book.live_currency : book.buy_currency
    stats.push({ label: book.live_price !== null ? "Market price" : "Paid", node: <CountUp value={price} decimals={2} format={(n) => formatCurrency(n, currency)} /> })
  }
  return stats.slice(0, 4)
}

function Stats({ book }: { book: Book }) {
  const stats = statsOf(book)
  if (stats.length === 0) return null
  return (
    // Phones: a row that wraps only when the next tile no longer fits (not a fixed two columns); from sm up, one row of equal tiles.
    <dl className="mt-6 flex flex-wrap pr-px pb-px sm:inline-grid sm:grid-flow-col sm:auto-cols-fr">
      {stats.map((s) => (
        <div key={s.label} className="-mr-px -mb-px min-w-32 border border-border bg-card/90 px-4 py-3 backdrop-blur-sm sm:min-w-28">
          <dt className="eyebrow mb-1">{s.label}</dt>
          <dd className="numeric font-display text-2xl leading-none font-medium">{s.node}</dd>
        </div>
      ))}
    </dl>
  )
}

interface HeroProps {
  book: Book
  heroRef: Ref<HTMLElement>
  onDeleted: () => void
}

export function DetailHero({ book, heroRef, onDeleted }: HeroProps) {
  const reduced = useReducedMotion()
  return (
    <header ref={heroRef} className="relative isolate border-b border-border print:border-0">
      <HeroBackdrop book={book} />
      <div className="mx-auto max-w-6xl px-4 pt-4 pb-10 sm:px-6 lg:px-8 lg:pb-14">
        <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm", className: "-ml-2 print:hidden" })}>
          <ArrowLeft aria-hidden="true" /> Collection
        </Link>
        <div className="mt-4 grid gap-8 md:grid-cols-[minmax(13rem,18rem)_1fr] md:items-center md:gap-12 lg:gap-16">
          <motion.div
            className="mx-auto w-48 sm:w-60 md:w-full"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24, rotateY: -18 }}
            animate={{ opacity: 1, y: 0, rotateY: 0 }}
            transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          >
            <TiltCover book={book} layoutId={`cover-${book.id}`} solid drift priority max={14} sizes="(max-width: 768px) 240px, 288px" />
          </motion.div>
          <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}>
            <Heading book={book} />
            <Labels book={book} />
            <Rating book={book} />
            <HeroReview book={book} />
            <Stats book={book} />
            <BookActions book={book} context="detail" onDeleted={onDeleted} className="mt-6 print:hidden" />
          </motion.div>
        </div>
      </div>
    </header>
  )
}
