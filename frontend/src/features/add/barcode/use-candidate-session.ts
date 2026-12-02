"use client"

import { useQuery } from "@tanstack/react-query"
import { useCallback, useMemo, useReducer, type Dispatch } from "react"
import { qk } from "@/lib/api/keys"
import { lookupApi } from "@/lib/api/resources"
import { useProviders } from "@/lib/api/hooks"
import type { BarcodeLookup } from "@/lib/api/schemas/lookup"
import { choiceReducer, coverUrlOf, initialChoice, resolveChoice, type Choice, type ChoiceAction, type ProviderCandidate } from "./candidates"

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

/**
 * What the owner has done to one code's result (asked every provider, picked fields). It lives above the animated
 * step container, so moving from "compare" to "review" does not forget it.
 */
export interface SessionState {
  code: string | null
  compareAll: boolean
  overrides: Choice
}
export const EMPTY_SESSION: SessionState = { code: null, compareAll: false, overrides: {} }
export type SessionAction = { code: string } & ({ type: "compare" } | { type: "choice"; action: ChoiceAction })
export type SessionStore = readonly [SessionState, Dispatch<SessionAction>]

function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  const base = state.code === action.code ? state : { ...EMPTY_SESSION, code: action.code }
  if (action.type === "compare") return { ...base, compareAll: true }
  return { ...base, overrides: choiceReducer(base.overrides, action.action) }
}

export const useSessionStore = (): SessionStore => useReducer(sessionReducer, EMPTY_SESSION)

/** Per-field provider choice: the backend-merged starting point plus whatever the owner overrode. */
function useChoice(entries: ProviderCandidate[], defaultProvider: string | null, merged: BarcodeLookup["merged"], overrides: Choice) {
  const initial = useMemo(() => initialChoice(entries, defaultProvider, merged), [entries, defaultProvider, merged])
  const choice = useMemo(() => ({ ...initial, ...overrides }), [initial, overrides])
  const resolved = useMemo(() => resolveChoice(entries, choice), [entries, choice])
  return { choice, resolved }
}

/**
 * Everything the result and review steps need for one barcode: the default lookup (with the backend's own fallback),
 * the optional "ask every provider" lookup, the entries to compare, the owner's per-field choice and the resolved values.
 * Create it keyed by code, so changing the code starts a fresh session.
 */
export function useCandidateSession(code: string, [state, send]: SessionStore) {
  const { names, configured } = useProviderInfo()
  const mine = state.code === code ? state : EMPTY_SESSION
  const compareAll = mine.compareAll
  const base = useQuery({ queryKey: qk.lookup.barcode(code, "default"), queryFn: () => lookupApi.barcode(code), staleTime: 5 * 60_000, retry: false })
  const all = useQuery({ queryKey: qk.lookup.barcode(code, "all"), queryFn: () => lookupApi.barcode(code, "all"), enabled: compareAll, staleTime: 5 * 60_000, retry: false })

  const source = all.data ?? base.data
  const results = useMemo<ProviderResult[]>(() => source?.results ?? [], [source])
  const entries = useMemo<ProviderCandidate[]>(() => results.flatMap((r) => (r.candidate ? [{ provider: r.provider, candidate: r.candidate }] : [])), [results])
  const defaultProvider = source?.default_provider ?? null
  const { choice, resolved } = useChoice(entries, defaultProvider, source?.merged ?? null, mine.overrides)
  const dispatch = useCallback((action: ChoiceAction) => send({ code, type: "choice", action }), [send, code])

  return {
    base,
    all,
    compareAll,
    requestAll: () => send({ code, type: "compare" }),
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
