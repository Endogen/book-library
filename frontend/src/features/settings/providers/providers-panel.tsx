"use client"

import { Reorder } from "motion/react"
import { useEffect, useMemo, useRef, useState } from "react"
import { RadioGroup } from "@/components/ui/radio-group"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/codex/EmptyState"
import { Button } from "@/components/ui/button"
import { useProviders } from "@/lib/api/hooks"
import type { Provider } from "@/lib/api/schemas"
import { ProviderCard } from "./provider-card"
import { effectiveDefaultKey, moveItem } from "./provider-rules"
import { useProviderActions } from "./use-provider-actions"

const REORDER_DEBOUNCE_MS = 500

function Summary({ providers }: { providers: Provider[] }) {
  const defaultKey = effectiveDefaultKey(providers)
  const enabled = providers.filter((p) => p.enabled).length
  const name = providers.find((p) => p.key === defaultKey)?.name
  return (
    <p className="text-sm text-muted-foreground">
      <span className="numeric font-medium text-foreground">{enabled}</span> of {providers.length} enabled
      {name && (
        <>
          {" "}
          · lookups start with <span className="font-medium text-foreground">{name}</span>
        </>
      )}
    </p>
  )
}

/** Local order while dragging; the server order is adopted whenever it changes. */
function useOrder(providers: Provider[]) {
  const serverKeys = useMemo(() => providers.map((p) => p.key), [providers])
  const signature = serverKeys.join("|")
  const [local, setLocal] = useState<{ signature: string; keys: string[] }>({ signature, keys: serverKeys })
  const keys = local.signature === signature ? local.keys : serverKeys
  const setKeys = (next: string[]) => setLocal({ signature, keys: next })
  return { keys, setKeys }
}

function ProviderList({ providers }: { providers: Provider[] }) {
  const { toggle, makeDefault, reorder } = useProviderActions()
  const { keys, setKeys } = useOrder(providers)
  const [announcement, setAnnouncement] = useState("")
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const byKey = useMemo(() => new Map(providers.map((p) => [p.key, p])), [providers])
  const ordered = keys.map((k) => byKey.get(k)).filter((p): p is Provider => !!p)
  const latest = useRef(ordered)
  useEffect(() => {
    latest.current = ordered
  })
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])

  const persist = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => reorder.mutate(latest.current), REORDER_DEBOUNCE_MS)
  }
  const move = (key: string, delta: -1 | 1) => {
    const from = keys.indexOf(key)
    const to = from + delta
    if (to < 0 || to >= keys.length) return
    const name = byKey.get(key)?.name ?? "Provider"
    setKeys(moveItem(keys, from, to))
    setAnnouncement(`${name} moved to position ${to + 1} of ${keys.length}.`)
    persist()
  }
  const busy = toggle.isPending || makeDefault.isPending
  const defaultKey = effectiveDefaultKey(providers) ?? ""

  return (
    <RadioGroup value={defaultKey} onValueChange={(key) => { const next = byKey.get(String(key)); if (next && !next.is_default) makeDefault.mutate(next) }} aria-label="Default provider" className="gap-0">
      <Reorder.Group axis="y" values={keys} onReorder={setKeys} as="ul" className="grid grid-cols-1 gap-4" aria-label="Providers in priority order">
        {ordered.map((provider, index) => (
          <ProviderCard
            key={provider.key}
            provider={provider}
            index={index}
            count={ordered.length}
            busy={busy}
            onToggle={(enabled) => toggle.mutate({ provider, enabled })}
            onMove={(delta) => move(provider.key, delta)}
            onDragEnd={persist}
          />
        ))}
      </Reorder.Group>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </RadioGroup>
  )
}

export function ProvidersPanel() {
  const query = useProviders()
  if (query.isPending) return <Skeleton className="h-64 w-full" />
  if (query.isError) {
    return (
      <EmptyState
        role="alert"
        title="Providers could not be loaded"
        description={query.error.message}
        action={<Button onClick={() => query.refetch()}>Try again</Button>}
      />
    )
  }
  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="grid grid-cols-1 gap-1.5">
        <p className="max-w-prose text-sm text-muted-foreground">
          Providers answer barcode and title lookups. The <strong className="font-medium text-foreground">default</strong> goes first; if it has no hit, enabled providers are tried in
          the order shown. Drag the grip (or use the arrow keys on it) to change the order.
        </p>
        <Summary providers={query.data} />
      </div>
      <ProviderList providers={query.data} />
    </div>
  )
}
