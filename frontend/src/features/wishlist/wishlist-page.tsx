"use client"

import { Plus, RefreshCw } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { EmptyState } from "@/components/codex/EmptyState"
import { PageHeader } from "@/components/codex/PageShell"
import { Ribbon } from "@/components/codex/Ribbon"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { RequireAuth } from "@/features/auth"
import { isApiError } from "@/lib/api/errors"
import { useSettings } from "@/lib/api/hooks"
import type { WishItem } from "@/lib/api/schemas"
import { useAddWish, useRefreshWishPrice, useRemoveWish, useWishlist } from "@/lib/api/wishlist-hooks"
import { formatCurrency } from "@/lib/format"
import { wishInputOf } from "@/lib/wish-input"
import { AddWishDialog } from "./add-wish-dialog"
import { BoughtDialog } from "./bought-dialog"
import { EditWishDialog } from "./edit-wish-dialog"
import { filterWishes, sortWishes, summarize } from "./model"
import { useProviderName } from "./use-provider-name"
import { useWishlistUrl } from "./use-wishlist-url"
import { WishLedger } from "./wish-ledger"
import { WishRow, type WishActions } from "./wish-row"
import { WishToolbar } from "./wish-toolbar"

/** Empty wishlist: a lone ribbon over a ruled line, the page's one quiet drawing. */
function EmptyWishlist({ onAdd }: { onAdd: () => void }) {
  return (
    <EmptyState
      illustration={
        <span className="flex h-24 items-start gap-2 border-b border-rule-strong px-6" aria-hidden="true">
          <Ribbon tone="oxblood" length={64} />
          <Ribbon tone="brass" length={44} />
        </span>
      }
      title="Nothing on your wishlist yet"
      description="Keep the books you want here: scan one in a shop, search by title, or write it down. When you buy it, it moves into your collection."
      action={
        <Button variant="brass" onClick={onAdd}>
          <Plus aria-hidden="true" /> Add a wanted book
        </Button>
      }
    />
  )
}

function useRowActions(setBought: (i: WishItem) => void, setEditing: (i: WishItem) => void, locale: string) {
  const remove = useRemoveWish()
  const restore = useAddWish()
  const refresh = useRefreshWishPrice()
  const providerName = useProviderName()
  const actions: WishActions = {
    bought: setBought,
    edit: setEditing,
    remove: (item) =>
      remove.mutate(item, {
        onSuccess: () => toast(`Removed “${item.title}”`, { action: { label: "Undo", onClick: () => restore.mutate(wishInputOf(item)) } }),
        onError: (error) => toast.error(isApiError(error) ? error.message : "Could not remove it."),
      }),
    refresh: (item) =>
      refresh.mutate(item.id, {
        onSuccess: ({ item: next, answered, failed }) => {
          const source = providerName(next.live_source)
          if (answered.length > 0 && next.live_price !== null) toast.success(`${formatCurrency(next.live_price, next.live_currency, locale)} today at ${source}`)
          else if (answered.length > 0) toast(`No price today; ${source} says ${next.live_availability?.replace("_", " ")}`)
          else toast(failed.length > 0 ? `No answer: ${failed.map((f) => f.error).join("; ")}` : "No provider has a price for it yet.")
        },
        onError: (error) => toast.error(isApiError(error) ? error.message : "Could not check the price."),
      }),
  }
  return { actions, refreshing: refresh.isPending ? (refresh.variables ?? null) : null }
}

function ListSkeleton() {
  return (
    <div role="status" aria-label="Loading the wishlist" className="space-y-6 pt-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex gap-4">
          <Skeleton className="aspect-[2/3] w-16 sm:w-[4.5rem]" />
          <div className="flex-1 space-y-2 pt-1">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** The owner's currency and locale (site settings), with the app's defaults until they load. */
function useSiteFormat() {
  const settings = useSettings().data
  return { siteCurrency: settings?.currency ?? "EUR", locale: settings?.locale ?? "en" }
}

function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border-l-2 border-destructive py-2 pl-3 text-sm">
      {isApiError(error) ? `The wishlist did not load: ${error.message}` : "The wishlist did not load."}
      <Button size="sm" variant="outline" onClick={onRetry}>
        <RefreshCw aria-hidden="true" /> Try again
      </Button>
    </div>
  )
}

interface ListProps {
  url: ReturnType<typeof useWishlistUrl>
  items: WishItem[]
  locale: string
  actions: WishActions
  refreshing: string | null
}

/** Totals, the toolbar and the rows (sorted and filtered here: the whole list is loaded). */
function WishList({ url, items, locale, actions, refreshing }: ListProps) {
  const [q, setQ] = useState("")
  const summary = useMemo(() => summarize(items), [items])
  const shown = useMemo(() => sortWishes(filterWishes(items, { priority: url.priority, q }), url.sort), [items, url.priority, url.sort, q])
  return (
    <>
      <WishLedger summary={summary} locale={locale} />
      <WishToolbar priority={url.priority} counts={{ ...summary.byPriority, all: summary.count }} onPriority={url.setPriority} sort={url.sort} onSort={url.setSort} q={q} onQ={setQ} />
      {shown.length > 0 ? (
        <ul aria-label="Wished books" className="border-t-[3px] border-double border-rule-strong">
          {shown.map((item) => (
            <WishRow key={item.id} item={item} actions={actions} locale={locale} refreshing={refreshing === item.id} />
          ))}
        </ul>
      ) : (
        <EmptyState
          title="Nothing matches"
          description="No wished book fits this priority and filter."
          action={
            <Button variant="outline" onClick={() => (setQ(""), url.setPriority(null))}>
              Show all
            </Button>
          }
        />
      )}
    </>
  )
}

const NO_ITEMS: WishItem[] = []

function WishlistBody() {
  const url = useWishlistUrl()
  const query = useWishlist()
  const { siteCurrency, locale } = useSiteFormat()
  const [bought, setBought] = useState<WishItem | null>(null)
  const [editing, setEditing] = useState<WishItem | null>(null)
  const { actions, refreshing } = useRowActions(setBought, setEditing, locale)
  const items = query.data?.items ?? NO_ITEMS
  const openAdd = () => url.openAdd("isbn")

  return (
    <>
      <PageHeader
        eyebrow="Library"
        title="Wishlist"
        description="Books you want but do not own yet, most wanted first."
        actions={
          // Phones add with the floating "+", which opens this dialog on this page.
          <Button variant="brass" onClick={openAdd} className="hidden md:inline-flex">
            <Plus aria-hidden="true" /> Add a wanted book
          </Button>
        }
      />
      {query.isPending && <ListSkeleton />}
      {query.isError && <LoadError error={query.error} onRetry={() => void query.refetch()} />}
      {query.isSuccess && items.length === 0 && <EmptyWishlist onAdd={openAdd} />}
      {items.length > 0 && <WishList url={url} items={items} locale={locale} actions={actions} refreshing={refreshing} />}
      <AddWishDialog tab={url.add} onTab={url.openAdd} onClose={url.closeAdd} siteCurrency={siteCurrency} />
      <BoughtDialog item={bought} siteCurrency={siteCurrency} onClose={() => setBought(null)} />
      <EditWishDialog item={editing} siteCurrency={siteCurrency} onClose={() => setEditing(null)} />
    </>
  )
}

/** `/wishlist`: owner only (the API answers 401 to visitors, so they get the sign-in prompt instead). */
export function WishlistPage() {
  return (
    <RequireAuth title="The wishlist is private" description="Sign in to see and keep the books you want.">
      <WishlistBody />
    </RequireAuth>
  )
}
