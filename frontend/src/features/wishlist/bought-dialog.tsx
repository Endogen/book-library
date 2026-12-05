"use client"

import { useRouter } from "next/navigation"
import { useId, useState, type FormEvent } from "react"
import { toast } from "sonner"
import { BookCover } from "@/components/codex/BookCover"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { isApiError } from "@/lib/api/errors"
import type { WishItem } from "@/lib/api/schemas"
import { useAcquireWish } from "@/lib/api/wishlist-hooks"
import { parsePrice, purchaseDraft, type PurchaseDraft } from "./model"
import { MoneyField } from "./wish-fields"

function conflictBookId(error: unknown): string | null {
  if (!isApiError(error) || error.code !== "barcode_exists") return null
  const id = (error.details as { book_id?: unknown } | undefined)?.book_id
  return typeof id === "string" ? id : null
}

function PurchaseForm({ item, siteCurrency, onDone }: { item: WishItem; siteCurrency: string; onDone: () => void }) {
  const router = useRouter()
  const acquire = useAcquireWish()
  const [draft, setDraft] = useState<PurchaseDraft>(() => purchaseDraft(item, siteCurrency))
  const dateId = useId()
  const shopId = useId()
  const price = parsePrice(draft.price)
  const priceError = Number.isNaN(price) ? "Type a price like 12.50, or leave it empty." : null
  const set = (patch: Partial<PurchaseDraft>) => setDraft((d) => ({ ...d, ...patch }))
  const owned = conflictBookId(acquire.error)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (priceError) return
    acquire.mutate(
      { id: item.id, purchase: { buy_price: price, buy_currency: price === null ? null : draft.currency, buy_date: draft.date || null, bought_at: draft.shop.trim() || null } },
      {
        onSuccess: (book) => {
          onDone()
          toast.success(`“${book.title}” is in your collection`, { action: { label: "Open", onClick: () => router.push(`/books/${book.id}`) } })
        },
      },
    )
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <div className="flex items-center gap-4">
        <BookCover book={{ ...item, spine_color: null }} alt="" sizes="56px" elevation="paper" className="w-14 shrink-0" />
        <div className="min-w-0">
          <p className="font-display text-lg leading-snug">{item.title}</p>
          {item.authors.length > 0 && <p className="text-sm text-muted-foreground">{item.authors.join(", ")}</p>}
        </div>
      </div>
      <MoneyField label="Price paid" amount={draft.price} currency={draft.currency} onAmount={(v) => set({ price: v })} onCurrency={(v) => set({ currency: v })} invalid={!!priceError} error={priceError} hint="Filled in from today's price; change it to what you paid." />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor={dateId} className="eyebrow block">
            Bought on
          </label>
          <Input id={dateId} type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={shopId} className="eyebrow block">
            Where
          </label>
          <Input id={shopId} placeholder="Shop or seller" value={draft.shop} maxLength={500} onChange={(e) => set({ shop: e.target.value })} />
        </div>
      </div>
      {acquire.error && (
        <p role="alert" className="text-sm text-destructive">
          {owned ? (
            <>
              Your collection already has a book with this barcode.{" "}
              <a href={`/books/${owned}`} className="underline underline-offset-4">
                Open it
              </a>{" "}
              and remove this wish instead.
            </>
          ) : isApiError(acquire.error) ? (
            acquire.error.message
          ) : (
            "That did not work. Try again."
          )}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="brass" disabled={acquire.isPending || !!priceError}>
          {acquire.isPending && <Spinner />} Add to collection
        </Button>
      </DialogFooter>
    </form>
  )
}

/** "Bought it": asks only for the purchase; everything else (details, cover, today's price) comes along. */
export function BoughtDialog({ item, siteCurrency, onClose }: { item: WishItem | null; siteCurrency: string; onClose: () => void }) {
  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Move to your collection</DialogTitle>
          <DialogDescription>Its details and cover come along. You can edit everything later.</DialogDescription>
        </DialogHeader>
        {item && <PurchaseForm key={item.id} item={item} siteCurrency={siteCurrency} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
