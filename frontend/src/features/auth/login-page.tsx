"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useEffect } from "react"
import { PageShell } from "@/components/codex/PageShell"
import { PaperCard } from "@/components/codex/PaperCard"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/lib/api/hooks"
import { safeReturnTo } from "@/lib/return-to"
import { LoginForm } from "./login-form"

/** `/login` — the full-page twin of the login dialog. */
export function LoginPage() {
  const router = useRouter()
  const next = safeReturnTo(useSearchParams().get("next")) ?? "/"
  const { authenticated, isLoading, setupRequired } = useAuth()
  // The one redirect: it covers an owner who is already signed in and a sign-in here (which flips `authenticated`).
  useEffect(() => {
    if (authenticated) router.replace(next)
  }, [authenticated, next, router])

  return (
    <PageShell width="prose" className="grid min-h-[70dvh] place-items-center">
      <div className="w-full max-w-sm">
        <p className="eyebrow mb-3 text-center">Owner access</p>
        <h1 className="mb-6 text-center font-display text-headline font-medium">{setupRequired ? "Set up Codex" : "Sign in"}</h1>
        {isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <PaperCard padding="lg" corners={["tr", "bl"]}>
            <LoginForm />
          </PaperCard>
        )}
        <p className="mt-4 text-center text-sm text-muted-foreground">Browsing needs no account. Only the owner can change the library.</p>
      </div>
    </PageShell>
  )
}
