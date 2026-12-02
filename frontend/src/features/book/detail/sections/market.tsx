"use client"

import { ArrowUpRight, RefreshCw } from "lucide-react"
import dynamic from "next/dynamic"
import { ChartCard } from "@/components/codex/ChartCard"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/lib/api/hooks"
import type { Availability, Book } from "@/lib/api/schemas"
import { formatCurrency } from "@/lib/format"
import { cn } from "@/lib/utils"
import { AVAILABILITY_LABEL, AVAILABILITY_TONE, formatDelta, priceDelta, priceSeries, sourceHost, type AvailabilityTone } from "../../lib/price"
import { relativeTime } from "../../lib/time"
import { CountUp } from "../count-up"
import { useLiveRefresh } from "../use-live-refresh"

const MarketChart = dynamic(() => import("./market-chart"), { ssr: false, loading: () => <Skeleton className="h-full w-full" /> })

const PILL: Record<AvailabilityTone, "forest" | "oxblood" | "outline" | "brass"> = { positive: "forest", negative: "oxblood", neutral: "outline", notice: "brass" }

function AvailabilityPill({ value }: { value: Availability | null }) {
  if (!value) return null
  return <Badge variant={PILL[AVAILABILITY_TONE[value]]}>{AVAILABILITY_LABEL[value]}</Badge>
}

function Delta({ book }: { book: Book }) {
  const delta = priceDelta(book.live_price, book.buy_price)
  if (!delta) return null
  const format = (v: number) => formatCurrency(v, book.live_currency ?? book.buy_currency)
  const tone = delta.direction === "up" ? "text-success" : delta.direction === "down" ? "text-oxblood" : "text-muted-foreground"
  const glyph = delta.direction === "up" ? "▲" : delta.direction === "down" ? "▼" : "■"
  return (
    <p className={cn("numeric mt-1 flex items-center gap-1.5 text-sm font-medium", tone)}>
      <span aria-hidden="true" className="text-[0.6rem]">
        {glyph}
      </span>
      {formatDelta(delta, format)}
      <span className="font-normal text-muted-foreground">against the {formatCurrency(book.buy_price, book.buy_currency)} paid</span>
    </p>
  )
}

function Quote({ book }: { book: Book }) {
  const host = sourceHost(book.live_url)
  const ago = relativeTime(book.live_checked_at)
  return (
    <div>
      <p className="eyebrow mb-1.5">Market price</p>
      <p className="numeric font-display text-5xl leading-none font-medium tracking-tight">
        {book.live_price === null ? "—" : <CountUp value={book.live_price} decimals={2} format={(n) => formatCurrency(n, book.live_currency)} />}
      </p>
      <Delta book={book} />
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <AvailabilityPill value={book.live_availability} />
        {host && book.live_url && (
          <a href={book.live_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1 text-brass-text underline underline-offset-4 outline-none hover:decoration-current focus-visible:ring-2 focus-visible:ring-ring/70">
            {host} <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </a>
        )}
        {!host && book.live_source && <span className="text-muted-foreground">{book.live_source}</span>}
        {ago && book.live_checked_at && (
          <time dateTime={book.live_checked_at} title={new Date(book.live_checked_at).toLocaleString()} className="text-xs text-muted-foreground">
            checked {ago}
          </time>
        )}
      </div>
    </div>
  )
}

export function RefreshButton({ bookId }: { bookId: string }) {
  const { authenticated } = useAuth()
  const refresh = useLiveRefresh(bookId)
  if (!authenticated) return null
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => refresh.mutate()} disabled={refresh.isPending}>
      <RefreshCw aria-hidden="true" className={cn(refresh.isPending && "animate-spin")} /> {refresh.isPending ? "Checking…" : "Refresh now"}
    </Button>
  )
}

function HistoryTable({ rows, currency }: { rows: ReturnType<typeof priceSeries>; currency: string | null }) {
  return (
    <table className="w-full text-left">
      <caption className="sr-only">Price history</caption>
      <thead>
        <tr>
          <th className="py-1 pr-4 font-medium">Checked</th>
          <th className="py-1 font-medium">Price</th>
        </tr>
      </thead>
      <tbody>
        {[...rows].reverse().map((p) => (
          <tr key={p.t} className="border-t border-border">
            <td className="py-1 pr-4">{new Date(p.t).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}</td>
            <td className="numeric py-1">{formatCurrency(p.price, currency)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function MarketSection({ book }: { book: Book }) {
  const points = priceSeries(book.price_history)
  const currency = book.live_currency ?? book.buy_currency
  const hasQuote = book.live_price !== null
  if (!hasQuote && points.length === 0) {
    return (
      <div className="border border-dashed border-rule-strong p-6 text-sm text-muted-foreground">
        <p>No market data for this book yet. Prices appear once the backend has checked a bookshop for it.</p>
        <div className="mt-3">
          <RefreshButton bookId={book.id} />
        </div>
      </div>
    )
  }
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(15rem,20rem)_1fr]">
      <div>
        <Quote book={book} />
        <div className="mt-4">
          <RefreshButton bookId={book.id} />
        </div>
      </div>
      <ChartCard title="Price history" description={`${points.length} ${points.length === 1 ? "quote" : "quotes"}`} status={points.length > 1 ? "ready" : "empty"} emptyMessage="One quote so far. The history line appears after the next check." height={220} table={<HistoryTable rows={points} currency={currency} />}>
        <MarketChart points={points} currency={currency} paid={book.buy_price} />
      </ChartCard>
    </div>
  )
}
