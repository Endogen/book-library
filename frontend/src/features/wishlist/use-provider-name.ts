"use client"

import { useProviders } from "@/lib/api/hooks"

/** A provider's display name ("Google Books") for its key, the key itself until the list has loaded. */
export function useProviderName() {
  const providers = useProviders().data ?? []
  return (key: string | null | undefined) => (key ? (providers.find((p) => p.key === key)?.name ?? key) : null)
}
