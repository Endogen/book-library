"use client"

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query"
import { useEffect, useMemo, useRef } from "react"
import { useHydrated } from "@/hooks/use-hydrated"
import type { BookFilters } from "@/lib/filters/codec"
import { qk } from "./keys"
import { PAGE_SIZE, authApi, booksApi, dataApi, facetsApi, providersApi, settingsApi, tokensApi } from "./resources"
import type {
  AppSettings,
  AppSettingsUpdate,
  AuthState,
  Book,
  BookPage,
  BookSummary,
  ProviderUpdate,
  ViewMode,
} from "./schemas"

/* ------------------------------------------------------------------ books */

/**
 * Infinite book list for a filter set. `initialPage` (SSR-prefetched first page) seeds the cache
 * so the first paint needs no client round trip.
 */
export function useBooks(filters: BookFilters, opts: { initialPage?: BookPage; pageSize?: number } = {}) {
  const pageSize = opts.pageSize ?? PAGE_SIZE
  const query = useInfiniteQuery({
    queryKey: qk.books.list(filters),
    queryFn: ({ pageParam, signal }) => booksApi.list(filters, { limit: pageSize, offset: pageParam }, signal),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.offset + last.items.length < last.total ? last.offset + last.limit : undefined),
    placeholderData: keepPreviousData,
    initialData: opts.initialPage ? { pages: [opts.initialPage], pageParams: [0] } : undefined,
  })
  const books = useMemo(() => flattenBooks(query.data), [query.data])
  return { ...query, books, total: query.data?.pages[0]?.total ?? 0 }
}

export function flattenBooks(data: InfiniteData<BookPage> | undefined): BookSummary[] {
  return data ? data.pages.flatMap((p) => p.items) : []
}

export function useBook(id: string | null | undefined) {
  return useQuery({
    queryKey: qk.books.detail(id ?? ""),
    queryFn: ({ signal }) => booksApi.get(id as string, signal),
    enabled: !!id,
  })
}

export const useFacets = () => useQuery({ queryKey: qk.facets, queryFn: ({ signal }) => facetsApi.get(signal), staleTime: 5 * 60_000 })
export const useProviders = () => useQuery({ queryKey: qk.providers, queryFn: providersApi.list })
export const useSettings = () => useQuery({ queryKey: qk.settings, queryFn: settingsApi.get })
export const useTokens = () => useQuery({ queryKey: qk.tokens, queryFn: tokensApi.list })

/* -------------------------------------------------------------------- auth */

const ANONYMOUS: AuthState = { authenticated: false, setup_required: false }

export function useAuth() {
  const qc = useQueryClient()
  const query = useQuery({ queryKey: qk.auth, queryFn: ({ signal }) => authApi.me(signal), staleTime: 60_000, retry: 1 })
  const adopt = (state: AuthState) => qc.setQueryData(qk.auth, state)
  const login = useMutation({ mutationFn: authApi.login, onSuccess: adopt })
  const setup = useMutation({ mutationFn: authApi.setup, onSuccess: adopt })
  const logout = useMutation({
    mutationFn: authApi.logout,
    onSuccess: () => adopt(ANONYMOUS),
  })
  // Until hydrated, report "loading" so server HTML and the first client render agree.
  const hydrated = useHydrated()
  const state = hydrated ? (query.data ?? ANONYMOUS) : ANONYMOUS
  return {
    isLoading: !hydrated || query.isPending,
    isError: query.isError,
    authenticated: state.authenticated,
    setupRequired: state.setup_required,
    login,
    setup,
    logout,
  }
}

/**
 * What the backend returns depends on who asks: the owner's private fields and files are left out for a visitor. The server
 * renders pages without the owner's cookie, so what it hands over is the visitor's copy. Whenever the viewer turns out to be
 * the owner (first load, sign-in) or stops being one (sign-out), everything cached is refetched. Mounted once, in Providers.
 */
export function useRefetchWhenViewerChanges() {
  const qc = useQueryClient()
  const { authenticated, isLoading } = useAuth()
  const seen = useRef(false)
  useEffect(() => {
    if (isLoading || seen.current === authenticated) return
    seen.current = authenticated
    void qc.invalidateQueries({ predicate: (query) => query.queryKey[0] !== qk.auth[0] })
  }, [authenticated, isLoading, qc])
}

/* --------------------------------------------------------------- mutations */

/**
 * Refetch every book list and detail, the facet counts and the analytics computed from the books (results, drill-down,
 * insights, health, goals; not the catalog, not the dashboard definitions): what any change to the library's books needs.
 */
export function invalidateBooks(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: qk.books.all }),
    qc.invalidateQueries({ queryKey: qk.facets }),
    ...qk.analytics.fromBooks.map((queryKey) => qc.invalidateQueries({ queryKey })),
  ])
}

/**
 * After deleting books: a deleted book's detail must be forgotten, not refetched (the refetch would 404 and flash
 * "not found" before the redirect lands); every list and the facet counts refetch.
 */
export function forgetDeletedBooks(qc: QueryClient, ids: readonly string[]) {
  for (const id of ids) qc.removeQueries({ queryKey: qk.books.detail(id) })
  return invalidateBooks(qc)
}

/** Sets or clears the star rating. The detail cache changes at once (the stars stay where the owner clicked) and rolls back on failure. */
export function useRateBook(id: string) {
  const qc = useQueryClient()
  const key = qk.books.detail(id)
  return useMutation({
    mutationFn: (rating: number | null) => booksApi.update(id, { rating }),
    onMutate: async (rating) => {
      await qc.cancelQueries({ queryKey: key })
      const previous = qc.getQueryData<Book>(key)
      if (previous) qc.setQueryData<Book>(key, { ...previous, rating })
      return { previous }
    },
    onError: (_error, _rating, context) => {
      if (context?.previous) qc.setQueryData(key, context.previous)
    },
    onSuccess: (book) => qc.setQueryData(key, book),
    onSettled: () => invalidateBooks(qc),
  })
}

export function useDeleteBooks() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (ids: string[]) => {
      const results = await Promise.allSettled(ids.map((id) => booksApi.remove(id)))
      const failed = results.filter((r) => r.status === "rejected").length
      if (failed) throw new Error(`${failed} of ${ids.length} books could not be deleted.`)
      return ids.length
    },
    onSettled: (_done, _error, ids) => forgetDeletedBooks(qc, ids),
  })
}

export function useUpdateProvider() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ key, update }: { key: string; update: ProviderUpdate }) => providersApi.update(key, update),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.providers }),
  })
}

export const useTestProvider = () => useMutation({ mutationFn: providersApi.test })

export function useUpdateSettings() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (s: AppSettingsUpdate) => settingsApi.put(s), onSuccess: (s) => qc.setQueryData(qk.settings, s) })
}

/** Saves the account's default collection view. The cached settings change at once and roll back if the save fails. */
export function useSetDefaultView() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (view: ViewMode) => settingsApi.put({ ui: { default_view: view } }),
    onMutate: async (view) => {
      await qc.cancelQueries({ queryKey: qk.settings })
      const previous = qc.getQueryData<AppSettings>(qk.settings)
      if (previous) qc.setQueryData<AppSettings>(qk.settings, { ...previous, ui: { ...previous.ui, default_view: view } })
      return { previous }
    },
    onError: (_error, _view, context) => {
      if (context?.previous) qc.setQueryData(qk.settings, context.previous)
    },
    onSuccess: (settings) => qc.setQueryData(qk.settings, settings),
  })
}

export function useCreateToken() {
  const qc = useQueryClient()
  // The reply carries the one-time plaintext token: gcTime 0 drops it from the mutation cache the moment
  // the form lets go of the mutation (it calls reset() once the reveal dialog owns the value).
  return useMutation({ mutationFn: tokensApi.create, gcTime: 0, onSuccess: () => qc.invalidateQueries({ queryKey: qk.tokens }) })
}

export function useRevokeToken() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: tokensApi.revoke, onSuccess: () => qc.invalidateQueries({ queryKey: qk.tokens }) })
}

export function useImportFile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (args: Parameters<typeof dataApi.importFile>[1] & { file: File }) => dataApi.importFile(args.file, args),
    onSettled: (_result, _error, args) => (args.dryRun ? undefined : invalidateAfterImport(qc)),
  })
}

export function useImportCsv() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (args: Parameters<typeof dataApi.importCsv>[1] & { file: File }) => dataApi.importCsv(args.file, args),
    onSettled: (_result, _error, args) => (args.dryRun ? undefined : invalidateAfterImport(qc)),
  })
}

/**
 * An import can change books, facets, settings and providers (whole-library archives carry both). Runs after a
 * failed or aborted real import too: once the upload is through, the server finishes the import whatever the browser does.
 */
function invalidateAfterImport(qc: QueryClient) {
  return Promise.all([
    invalidateBooks(qc),
    qc.invalidateQueries({ queryKey: qk.settings }),
    qc.invalidateQueries({ queryKey: qk.providers }),
    qc.invalidateQueries({ queryKey: qk.analytics.all }),
  ])
}
