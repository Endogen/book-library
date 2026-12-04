"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { invalidateBooks } from "@/lib/api/hooks"
import { booksApi } from "@/lib/api/resources"

/**
 * Owner action: ask the backend to check the market now, then reload the book (new price and history point), the lists
 * (live price column) and the analytics built on live values.
 */
export function useLiveRefresh(bookId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => booksApi.refreshLive(bookId),
    onSuccess: async (result) => {
      await invalidateBooks(qc)
      toast.success(result.live.live_price === null ? "Checked: no price found" : "Market price updated")
    },
    onError: (error) => toast.error("Could not refresh the market", { description: error instanceof Error ? error.message : undefined }),
  })
}
