"use client"

import { useQuery } from "@tanstack/react-query"
import { useMemo, useReducer, useState } from "react"
import { qk } from "@/lib/api/keys"
import { lookupApi } from "@/lib/api/resources"
import { useProviders } from "@/lib/api/hooks"
import type { BarcodeLookup } from "@/lib/api/schemas/lookup"
import { choiceReducer, coverUrlOf, initialChoice, resolveChoice, type Choice, type ProviderCandidate } from "./candidates"

type ProviderResult = BarcodeLookup["results"][number]

function useProviderInfo() {
  const providers = useProviders()
  return useMemo(() => {
    const list = providers.data ?? []
    return {
      names: Object.fromEntries(list.map((p) => [p.key, p.name])) as Record<string, string>,
      configured: list.filter((p) => p.enabled && p.configured && p.capabilities.includes("metadata")),
    }
  }, [providers.data])
}

/** Per-field provider choice: the backend-merged starting point plus whatever the owner overrode. */
function useChoice(entries: ProviderCandidate[], defaultProvider: string | null, merged: BarcodeLookup["merged"]) {
  const [overrides, dispatch] = useReducer(choiceReducer, {} as Choice)
  const initial = useMemo(() => initialChoice(entries, defaultProvider, merged), [entries, defaultProvider, merged])
  const choice = useMemo(() => ({ ...initial, ...overrides }), [initial, overrides])
  const resolved = useMemo(() => resolveChoice(entries, choice), [entries, choice])
  return { choice, dispatch, resolved }
}

/**
 * Everything the result and review steps need for one barcode: the default lookup (with the backend's own fallback),
 * the optional "ask every provider" lookup, the entries to compare, the owner's per-field choice and the resolved values.
 * Create it keyed by code, so changing the code starts a fresh session.
 */
export function useCandidateSession(code: string) {
  const { names, configured } = useProviderInfo()
  const [compareAll, setCompareAll] = useState(false)
  const base = useQuery({ queryKey: qk.lookup.barcode(code, "default"), queryFn: () => lookupApi.barcode(code), staleTime: 5 * 60_000, retry: false })
  const all = useQuery({ queryKey: qk.lookup.barcode(code, "all"), queryFn: () => lookupApi.barcode(code, "all"), enabled: compareAll, staleTime: 5 * 60_000, retry: false })

  const source = all.data ?? base.data
  const results = useMemo<ProviderResult[]>(() => source?.results ?? [], [source])
  const entries = useMemo<ProviderCandidate[]>(() => results.flatMap((r) => (r.candidate ? [{ provider: r.provider, candidate: r.candidate }] : [])), [results])
  const defaultProvider = source?.default_provider ?? null
  const { choice, dispatch, resolved } = useChoice(entries, defaultProvider, source?.merged ?? null)

  return {
    base,
    all,
    compareAll,
    requestAll: () => setCompareAll(true),
    results,
    entries,
    choice,
    dispatch,
    resolved,
    coverUrl: coverUrlOf(resolved),
    names,
    configured,
    defaultProvider,
    duplicateId: source?.duplicate_book_id ?? null,
    isLoading: base.isPending,
    error: base.error,
    comparing: compareAll && all.isFetching,
    /** Providers that could not answer (never blocking). */
    failed: results.filter((r) => !r.ok),
    /** Providers that answered but have no record. */
    missed: results.filter((r) => r.ok && !r.candidate),
  }
}

export type CandidateSession = ReturnType<typeof useCandidateSession>
