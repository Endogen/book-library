"use client"

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { invalidateBooks, useAuth } from "./hooks"
import { qk } from "./keys"
import { wishlistApi } from "./resources"
import type { WishInput, WishItem, WishPage, WishPatch, WishPurchase } from "./schemas"

/** The whole wishlist (it is small: one request, sorted and filtered on the client). Owner only. */
export function useWishlist() {
  const { authenticated } = useAuth()
  return useQuery({ queryKey: qk.wishlist.list, queryFn: ({ signal }) => wishlistApi.list(signal), enabled: authenticated })
}

/** Replace (or drop, with `null`) one item in the cached list without a refetch. */
function patchCached(qc: QueryClient, id: string, next: WishItem | null) {
  qc.setQueryData<WishPage>(qk.wishlist.list, (page) => {
    if (!page) return page
    const items = next ? page.items.map((i) => (i.id === id ? next : i)) : page.items.filter((i) => i.id !== id)
    return { ...page, items, total: next ? page.total : Math.max(0, page.total - 1) }
  })
}

const refetchWishlist = (qc: QueryClient) => qc.invalidateQueries({ queryKey: qk.wishlist.all })

export function useAddWish() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (input: WishInput) => wishlistApi.create(input), onSuccess: () => refetchWishlist(qc) })
}

export function useUpdateWish() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: WishPatch }) => wishlistApi.update(id, patch),
    onSuccess: (item) => {
      patchCached(qc, item.id, item)
      return refetchWishlist(qc)
    },
  })
}

/** Removes at once from the cached list (the row leaves without waiting) and puts it back if the server refuses. */
export function useRemoveWish() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (item: WishItem) => wishlistApi.remove(item.id),
    onMutate: async (item) => {
      await qc.cancelQueries({ queryKey: qk.wishlist.list })
      const previous = qc.getQueryData<WishPage>(qk.wishlist.list)
      patchCached(qc, item.id, null)
      return { previous }
    },
    onError: (_error, _item, context) => {
      if (context?.previous) qc.setQueryData(qk.wishlist.list, context.previous)
    },
    onSettled: () => refetchWishlist(qc),
  })
}

/** Bought it: the item becomes a book. The collection, facets and analytics change too. */
export function useAcquireWish() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, purchase }: { id: string; purchase: WishPurchase }) => wishlistApi.acquire(id, purchase),
    onSuccess: (_book, { id }) => {
      patchCached(qc, id, null)
      return Promise.all([refetchWishlist(qc), invalidateBooks(qc)])
    },
  })
}

export function useRefreshWishPrice() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => wishlistApi.refreshLive(id),
    onSuccess: (result) => patchCached(qc, result.item.id, result.item),
  })
}

/** Owned or wished copies of a book, asked before adding it (needs a barcode or a title). */
export function useWishMatches(q: { barcode?: string | null; title?: string | null; author?: string | null }) {
  const barcode = q.barcode ?? ""
  const title = q.title?.trim() ?? ""
  const author = q.author?.trim() ?? ""
  return useQuery({
    queryKey: qk.wishlist.matches(barcode, title, author),
    queryFn: ({ signal }) => wishlistApi.matches({ barcode, title, author }, signal),
    enabled: !!barcode || title.length > 0,
    staleTime: 10_000,
  })
}
