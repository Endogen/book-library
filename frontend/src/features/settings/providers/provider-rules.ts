import type { Provider } from "@/lib/api/schemas"

/** Pure mirror of the backend's provider rules (ARCHITECTURE section 10), so the UI explains instead of failing with a 4xx. */
export interface Gate {
  allowed: boolean
  reason?: string
}

const ok: Gate = { allowed: true }
const no = (reason: string): Gate => ({ allowed: false, reason })

/** Until an owner picks one, the first enabled + configured provider by priority answers lookups. */
export function effectiveDefaultKey(providers: readonly Provider[]): string | null {
  const explicit = providers.find((p) => p.is_default)
  if (explicit) return explicit.key
  const active = providers.filter((p) => p.enabled && p.configured).sort((a, b) => a.priority - b.priority)
  return active[0]?.key ?? null
}

export function canToggleEnabled(provider: Provider, next: boolean): Gate {
  if (!next && provider.is_default) return no("This is the default provider. Make another provider the default first.")
  if (next && !provider.configured) return no("Add the required credentials first.")
  return ok
}

export function canMakeDefault(provider: Provider): Gate {
  if (provider.is_default) return no("Already the default.")
  if (!provider.configured) return no("Add the required credentials first.")
  return ok
}

export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items]
  const target = Math.max(0, Math.min(items.length - 1, to))
  const [moved] = next.splice(from, 1)
  next.splice(target, 0, moved)
  return next
}

export const PRIORITY_STEP = 10

/** New priorities for a display order (10, 20, 30 ...); lists only the providers that actually change. */
export function priorityUpdates(ordered: readonly Provider[]): { key: string; priority: number }[] {
  return ordered.flatMap((provider, index) => {
    const priority = (index + 1) * PRIORITY_STEP
    return provider.priority === priority ? [] : [{ key: provider.key, priority }]
  })
}
