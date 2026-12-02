"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { qk } from "@/lib/api/keys"
import { booksApi } from "@/lib/api/resources"

/** Owner action: ask the backend to check the market now, then reload the book (new price and history point). */
export function useLiveRefresh(bookId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => booksApi.refreshLive(bookId),
    onSuccess: async (block) => {
      await qc.invalidateQueries({ queryKey: qk.books.detail(bookId) })
      toast.success(block.live_price === null ? "Checked: no price found" : "Market price updated")
    },
    onError: (error) => toast.error("Could not refresh the market", { description: error instanceof Error ? error.message : undefined }),
  })
}
