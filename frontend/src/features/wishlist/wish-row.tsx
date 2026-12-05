"use client"

import { BookCheck, Ellipsis, ExternalLink, PencilLine, RefreshCw, ShoppingBag, Trash2 } from "lucide-react"
import Link from "next/link"
import { BookCover } from "@/components/codex/BookCover"
import { Ribbon } from "@/components/codex/Ribbon"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import type { WishItem } from "@/lib/api/schemas"
import { formatCurrency } from "@/lib/format"
import { formatIsbn13 } from "@/lib/isbn"
import { cn } from "@/lib/utils"
import { PRIORITY_LABELS, bestPrice, priceVerdict } from "./model"
import { useProviderName } from "./use-provider-name"
import { PRIORITY_RIBBON } from "./wish-fields"

export interface WishActions {
  bought: (item: WishItem) => void
  edit: (item: WishItem) => void
  remove: (item: WishItem) => void
  refresh: (item: WishItem) => void
}

const AVAILABILITY: Record<string, string> = { in_stock: "in stock", preorder: "pre-order", used_only: "used only", out_of_stock: "sold out", unknown: "" }

function Verdict({ item, locale }: { item: WishItem; locale: string }) {
  const verdict = priceVerdict(item)
  const target = item.target_price !== null ? formatCurrency(item.target_price, item.target_currency, locale) : null
  if (verdict.kind === "at_target")
    return (
      <span className="inline-flex items-center gap-1 border border-success/45 bg-success/10 px-1.5 py-0.5 text-xs font-medium text-success" data-verdict="at_target">
        At your price
      </span>
    )
  if (verdict.kind === "over_target")
    return (
      <span className="text-xs text-muted-foreground" data-verdict="over_target">
        <span className="numeric">{formatCurrency(verdict.over, item.target_currency, locale)}</span> over your {target}
      </span>
    )
  if (verdict.kind === "sold_out") return <span className="text-xs font-medium text-oxblood dark:text-[color-mix(in_oklab,var(--oxblood),white_45%)]">Sold out everywhere we asked</span>
  if (target) return <span className="text-xs text-muted-foreground">Your price {target}</span>
  return null
}

function PriceBlock({ item, locale }: { item: WishItem; locale: string }) {
  const best = bestPrice(item)
  const providerName = useProviderName()
  const availability = item.live_availability ? AVAILABILITY[item.live_availability] : ""
  const source = best?.kind === "live" ? [providerName(item.live_source), availability].filter(Boolean).join(", ") : "list price"
  return (
    <div className="flex min-w-0 flex-col gap-0.5 sm:items-end sm:text-right">
      {best ? (
        <p className="flex items-baseline gap-2 sm:flex-col sm:items-end sm:gap-0">
          <span className="numeric font-display text-xl leading-tight">{formatCurrency(best.amount, best.currency, locale)}</span>
          <span className="text-xs text-muted-foreground">{source}</span>
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{item.live_availability === "out_of_stock" ? "" : "No price yet"}</p>
      )}
      <Verdict item={item} locale={locale} />
    </div>
  )
}

function RowMenu({ item, actions, refreshing }: { item: WishItem; actions: WishActions; refreshing: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More for ${item.title}`} className="touch:size-11" />}>
        {refreshing ? <Spinner /> : <Ellipsis aria-hidden="true" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {item.barcode && (
          <DropdownMenuItem onClick={() => actions.refresh(item)} disabled={refreshing}>
            <RefreshCw aria-hidden="true" /> Check today&rsquo;s price
          </DropdownMenuItem>
        )}
        {item.live_url && (
          <DropdownMenuItem render={<a href={item.live_url} target="_blank" rel="noreferrer noopener" />}>
            <ExternalLink aria-hidden="true" /> Open the offer
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => actions.edit(item)}>
          <PencilLine aria-hidden="true" /> Edit
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => actions.remove(item)}>
          <Trash2 aria-hidden="true" /> Remove from wishlist
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Byline({ item }: { item: WishItem }) {
  const year = item.published_date?.slice(0, 4)
  const facts = [item.publisher, year, item.series_name && `${item.series_name}${item.series_index !== null ? ` #${item.series_index}` : ""}`].filter(Boolean)
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
      <span className={cn("small-caps tracking-wide", item.priority === "high" && "font-semibold text-oxblood dark:text-[color-mix(in_oklab,var(--oxblood),white_50%)]")}>{PRIORITY_LABELS[item.priority]} priority</span>
      {facts.map((fact) => (
        <span key={fact} className="before:mr-2 before:text-rule-strong before:content-['/']">
          {fact}
        </span>
      ))}
      {item.barcode && <span className="font-mono before:mr-2 before:font-sans before:text-rule-strong before:content-['/']">{formatIsbn13(item.barcode)}</span>}
    </p>
  )
}

function OwnedNotice({ item, onRemove }: { item: WishItem; onRemove: () => void }) {
  return (
    <div role="note" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-l-2 border-success bg-success/5 py-2 pr-2 pl-3 text-sm">
      <BookCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
      <span className="min-w-0 flex-1">This book is in your collection now.</span>
      <span className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" render={<Link href={`/books/${item.owned_book_id}`} />} nativeButton={false}>
          Open it
        </Button>
        <Button size="sm" variant="secondary" onClick={onRemove}>
          Remove from wishlist
        </Button>
      </span>
    </div>
  )
}

/** One wished book: a ledger line on wide screens, a card on phones. */
export function WishRow({ item, actions, locale, refreshing }: { item: WishItem; actions: WishActions; locale: string; refreshing: boolean }) {
  const ribbon = PRIORITY_RIBBON[item.priority]
  const owned = item.owned_book_id !== null
  return (
    <li className="group/wish border-b border-border last:border-b-0" data-testid="wish-row" data-wish-id={item.id}>
      <article aria-label={item.title} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-4 gap-y-3 py-5 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto] sm:gap-x-6">
        <div className="relative row-span-2 self-start sm:row-span-1">
          <BookCover book={{ ...item, spine_color: null }} alt="" sizes="72px" elevation="paper" className="w-full" />
          {ribbon && (
            <span aria-hidden="true" className="absolute -top-1 right-1.5 drop-shadow-sm">
              <Ribbon tone={ribbon} length={30} />
            </span>
          )}
        </div>
        <div className="min-w-0">
          <h2 className="font-display text-lg leading-snug font-medium text-pretty sm:text-xl">
            {item.title}
            {item.subtitle && <span className="font-normal text-muted-foreground">: {item.subtitle}</span>}
          </h2>
          {item.authors.length > 0 && <p className="mt-0.5 text-sm text-muted-foreground">{item.authors.join(", ")}</p>}
          <Byline item={item} />
          {item.notes && <p className="mt-2 max-w-prose border-l border-rule-strong pl-3 font-display text-sm italic text-muted-foreground">{item.notes}</p>}
          {owned && <OwnedNotice item={item} onRemove={() => actions.remove(item)} />}
        </div>
        <div className="col-start-2 flex min-w-0 flex-wrap items-end justify-between gap-3 sm:col-start-3 sm:row-start-1 sm:flex-col sm:items-end sm:justify-between">
          <PriceBlock item={item} locale={locale} />
          <div className="flex items-center gap-1">
            {!owned && (
              <Button size="sm" variant="outline" onClick={() => actions.bought(item)} aria-label={`Bought ${item.title}`}>
                <ShoppingBag aria-hidden="true" /> Bought it
              </Button>
            )}
            <RowMenu item={item} actions={actions} refreshing={refreshing} />
          </div>
        </div>
      </article>
    </li>
  )
}
