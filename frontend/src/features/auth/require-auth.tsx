"use client"

import { LockKeyhole } from "lucide-react"
import type { ReactNode } from "react"
import { EmptyState } from "@/components/codex/EmptyState"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/lib/api/hooks"
import { useAuthUi } from "./auth-ui"

interface RequireAuthProps {
  children: ReactNode
  /** Heading shown to anonymous visitors. */
  title?: string
  description?: string
  /** Replace the default prompt entirely. */
  fallback?: ReactNode
}

/**
 * Gate for owner-only UI. Renders children when authenticated, a sign-in prompt
 * (opening the login dialog) otherwise. Server-side authorisation is the real gate.
 */
export function RequireAuth({
  children,
  title = "This page is for the owner",
  description = "Sign in to add, edit or manage books. Everyone can browse the collection.",
  fallback,
}: RequireAuthProps) {
  const { isLoading, authenticated, setupRequired } = useAuth()
  const { openLogin } = useAuthUi()
  if (isLoading) return <Skeleton className="mx-auto my-16 h-40 w-full max-w-md" />
  if (authenticated) return <>{children}</>
  if (fallback) return <>{fallback}</>
  return (
    <EmptyState
      title={setupRequired ? "Welcome to Codex" : title}
      description={setupRequired ? "No admin password exists yet. Set one to start cataloguing." : description}
      illustration={<LockKeyhole className="size-10 text-brass-text" strokeWidth={1.25} aria-hidden="true" />}
      action={<Button onClick={openLogin}>{setupRequired ? "Set up Codex" : "Sign in"}</Button>}
    />
  )
}
