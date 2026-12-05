"use client"

import { BookmarkPlus } from "lucide-react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { isApiError } from "@/lib/api/errors"
import { useAddWish } from "@/lib/api/wishlist-hooks"
import { wishFromCandidate } from "@/lib/wish-input"
import type { Resolved } from "./candidates"

/** "Not now, but I want it": the looked-up book (as the owner chose its fields) goes on the wishlist, then the next scan. */
export function WishInstead({ code, resolved, coverUrl, provider, onDone }: { code: string; resolved: Resolved; coverUrl: string | null; provider: string | null; onDone: () => void }) {
  const router = useRouter()
  const add = useAddWish()
  const open = { label: "Open wishlist", onClick: () => router.push("/wishlist") }
  const wish = () =>
    add.mutate(
      { ...wishFromCandidate({ ...resolved, provider, cover_url: coverUrl }), barcode: code },
      {
        onSuccess: (item) => {
          toast.success(`“${item.title}” is on your wishlist`, { action: open })
          onDone()
        },
        onError: (error) => {
          if (isApiError(error) && error.code === "already_wished") toast("It is on your wishlist already", { action: open })
          else toast.error(isApiError(error) ? error.message : "Could not add it to the wishlist.")
        },
      },
    )
  return (
    <Button variant="ghost" className="min-h-11" onClick={wish} disabled={add.isPending} data-testid="wish-instead">
      {add.isPending ? <Spinner /> : <BookmarkPlus aria-hidden="true" />} Add to wishlist instead
    </Button>
  )
}
