"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useEffect, type ReactNode } from "react"
import { Skeleton } from "@/components/ui/skeleton"
import { useAuth } from "@/lib/api/hooks"

/**
 * Owner-only page body: visitors are sent to /login with a return URL (the page they asked for), so after signing
 * in they land exactly where they were going. While auth is loading a skeleton keeps the layout calm.
 */
export function OwnerOnly({ children }: { children: ReactNode }) {
  const { isLoading, authenticated } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const search = useSearchParams().toString()
  useEffect(() => {
    if (!isLoading && !authenticated) router.replace(`/login?next=${encodeURIComponent(search ? `${pathname}?${search}` : pathname)}`)
  }, [isLoading, authenticated, router, pathname, search])
  if (isLoading || !authenticated) return <Skeleton className="mx-auto my-16 h-40 w-full max-w-md" />
  return <>{children}</>
}
