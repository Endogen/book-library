"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useEffect } from "react"
import { PageShell } from "@/components/codex/PageShell"
import { PaperCard } from "@/components/codex/PaperCard"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/lib/api/hooks"
import { LoginForm } from "./login-form"

/** Only same-origin paths are allowed as `?next=`; anything else falls back to `/`. */
export function safeNext(value: string | null): string {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/"
}

/** `/login` — the full-page twin of the login dialog. */
export function LoginPage() {
  const router = useRouter()
  const next = safeNext(useSearchParams().get("next"))
  const { authenticated, isLoading, setupRequired } = useAuth()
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
            <LoginForm onSuccess={() => router.replace(next)} />
          </PaperCard>
        )}
        <p className="mt-4 text-center text-sm text-muted-foreground">Browsing needs no account. Only the owner can change the library.</p>
      </div>
    </PageShell>
  )
}
