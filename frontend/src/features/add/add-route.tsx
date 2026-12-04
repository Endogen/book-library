import type { ReactNode } from "react"
import { Suspense } from "@/components/suspense"
import { PageShell } from "@/components/codex/PageShell"
import { Skeleton } from "@/components/ui/skeleton"
import { OwnerOnly } from "./owner-only"

/** Shell of every owner-only add/edit route: width, Suspense for search params, redirect-to-login gate. */
export function AddRoute({ children, width = "wide" }: { children: ReactNode; width?: "prose" | "default" | "wide" }) {
  return (
    <PageShell width={width}>
      <Suspense fallback={<Skeleton className="mx-auto my-8 h-72 w-full max-w-3xl" />}>
        <OwnerOnly>{children}</OwnerOnly>
      </Suspense>
    </PageShell>
  )
}
