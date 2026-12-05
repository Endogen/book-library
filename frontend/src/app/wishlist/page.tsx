import { PageShell } from "@/components/codex/PageShell"
import { Suspense } from "@/components/suspense"
import { WishlistPage } from "@/features/wishlist"

export const metadata = { title: "Wishlist" }

/** Priority, sort and the add dialog live in the query string; the client page reads it, so it renders inside Suspense. */
export default function Page() {
  return (
    <PageShell>
      <Suspense>
        <WishlistPage />
      </Suspense>
    </PageShell>
  )
}
