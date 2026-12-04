"use client"

/**
 * Analytics platform: typed fetchers + TanStack hooks. The query engine is one endpoint
 * (`POST /analytics/query`), so every chart, KPI and explorer view is just a different `AnalyticsQuery`.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useCallback } from "react"
import { api } from "./client"
import { useAuth } from "./hooks"
import { bookSummarySchema } from "./schemas/book"
import { pageSchema } from "./schemas/common"
import { qk } from "./keys"
import {
  analyticsCatalogSchema,
  catalogForViewer,
  ownerOnlyKeysIn,
  analyticsQueryResultSchema,
  analyticsQuerySchema,
  dashboardSchema,
  dashboardsSchema,
  emptyGroup,
  goalsSchema,
  healthReportSchema,
  insightsSchema,
  type AnalyticsCatalog,
  type AnalyticsQuery,
  type DashboardInput,
  type DateRange,
  type FilterGroup,
  type GoalsInput,
} from "./schemas/analytics"
import { Limiter } from "./limiter"

/** Drill-down: `POST /analytics/books` returns the usual page of BookSummary. */
export const analyticsBooksSchema = pageSchema(bookSummarySchema)

/** Dashboards fire a dozen queries at once; keep a handful in flight so the page stays responsive. */
const queryLimiter = new Limiter(4)

export interface BooksRequest {
  filter: FilterGroup
  date_range?: DateRange | null
  date_field?: string
  sort?: string
  limit: number
  offset: number
}

export const analyticsApi = {
  catalog: (signal?: AbortSignal) => api.get("/analytics/catalog", { schema: analyticsCatalogSchema, signal }),
  query: (query: AnalyticsQuery, signal?: AbortSignal) =>
    queryLimiter.run(() => api.post("/analytics/query", analyticsQuerySchema.parse(query), { schema: analyticsQueryResultSchema, signal }), signal),
  books: (request: BooksRequest, signal?: AbortSignal) => api.post("/analytics/books", request, { schema: analyticsBooksSchema, signal }),
  insights: (limit: number, signal?: AbortSignal) => api.get("/analytics/insights", { schema: insightsSchema, query: { limit }, signal }),
  health: (signal?: AbortSignal) => api.get("/analytics/health", { schema: healthReportSchema, signal }),
  goals: (signal?: AbortSignal) => api.get("/analytics/goals", { schema: goalsSchema, signal }),
  putGoals: (goals: GoalsInput) => api.put("/analytics/goals", goals, { schema: goalsSchema }),
}

export const dashboardsApi = {
  list: (signal?: AbortSignal) => api.get("/dashboards", { schema: dashboardsSchema, signal }),
  create: (input: DashboardInput) => api.post("/dashboards", input, { schema: dashboardSchema }),
  /** `keepalive` lets the request outlive the page (autosave on `pagehide`). */
  update: (id: string, input: DashboardInput, options: { keepalive?: boolean } = {}) =>
    api.put(`/dashboards/${encodeURIComponent(id)}`, input, { schema: dashboardSchema, init: { keepalive: options.keepalive ?? false } }),
  remove: (id: string) => api.delete(`/dashboards/${encodeURIComponent(id)}`),
  reorder: (ids: string[]) => api.put("/dashboards/order", { ids }, { schema: dashboardsSchema }),
  restoreDefaults: () => api.post("/dashboards/restore-defaults", {}, { schema: dashboardsSchema }),
}

const STALE = 60_000

export function useAnalyticsCatalog(options: { enabled?: boolean } = {}) {
  const { authenticated } = useAuth()
  const select = useCallback((catalog: AnalyticsCatalog) => catalogForViewer(catalog, authenticated), [authenticated])
  return useQuery({ queryKey: qk.analytics.catalog, queryFn: ({ signal }) => analyticsApi.catalog(signal), staleTime: 30 * 60_000, enabled: options.enabled ?? true, select })
}

/**
 * Whether this viewer may run `query`: a visitor is refused (403) for anything built from the owner's private data, so the
 * page asks the catalog first and does not send the request. The owner needs no check.
 */
export function useQueryAccess(query: AnalyticsQuery): { checking: boolean; blockedBy: string[] } {
  const { authenticated, isLoading } = useAuth()
  const catalog = useQuery({
    queryKey: qk.analytics.catalog,
    queryFn: ({ signal }) => analyticsApi.catalog(signal),
    staleTime: 30 * 60_000,
    enabled: !authenticated,
    select: (c: AnalyticsCatalog) => ownerOnlyKeysIn(c, query),
  })
  // Until the session is known the viewer may be the owner: neither block nor run (an owner would flash "owner only").
  if (isLoading) return { checking: true, blockedBy: [] }
  if (authenticated) return { checking: false, blockedBy: [] }
  return { checking: catalog.isPending, blockedBy: catalog.data ?? [] }
}

/** Runs one query. Keeps the previous result on screen while a changed query loads (no chart flicker). */
export function useAnalyticsQuery(query: AnalyticsQuery, options: { enabled?: boolean } = {}) {
  const access = useQueryAccess(query)
  const hasContent = (query.measures?.length ?? 0) + (query.dimensions?.length ?? 0) > 0
  return useQuery({
    queryKey: qk.analytics.query(query),
    queryFn: ({ signal }) => analyticsApi.query(query, signal),
    placeholderData: keepPreviousData,
    staleTime: STALE,
    retry: (count, error) => count < 1 && !("status" in error && typeof error.status === "number" && error.status < 500),
    enabled: (options.enabled ?? hasContent) && !access.checking && access.blockedBy.length === 0,
  })
}

/** Drill-down: books matching a filter (click a chart mark). */
export const useAnalyticsBooks = (request: Omit<BooksRequest, "limit" | "offset"> | null, paging = { limit: 50, offset: 0 }) =>
  useQuery({
    queryKey: qk.analytics.books(request ?? { filter: emptyGroup() }, paging),
    queryFn: ({ signal }) => analyticsApi.books({ ...(request as Omit<BooksRequest, "limit" | "offset">), ...paging }, signal),
    enabled: request !== null,
    placeholderData: keepPreviousData,
    staleTime: STALE,
  })

export const useInsights = (limit = 12) =>
  useQuery({ queryKey: qk.analytics.insights(limit), queryFn: ({ signal }) => analyticsApi.insights(limit, signal), staleTime: 5 * 60_000 })
export const useAnalyticsHealth = () => useQuery({ queryKey: qk.analytics.health, queryFn: ({ signal }) => analyticsApi.health(signal), staleTime: STALE })
export const useGoals = () => useQuery({ queryKey: qk.analytics.goals, queryFn: ({ signal }) => analyticsApi.goals(signal) })

export function useSaveGoals() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: analyticsApi.putGoals, onSuccess: (g) => qc.setQueryData(qk.analytics.goals, g) })
}

export const useDashboards = () => useQuery({ queryKey: qk.dashboards.all, queryFn: ({ signal }) => dashboardsApi.list(signal), staleTime: STALE })

export function useCreateDashboard() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: dashboardsApi.create, onSuccess: () => qc.invalidateQueries({ queryKey: qk.dashboards.all }) })
}

export function useUpdateDashboard() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: DashboardInput }) => dashboardsApi.update(id, input),
    onSuccess: (saved) => {
      qc.setQueryData(qk.dashboards.detail(saved.id), saved)
      qc.invalidateQueries({ queryKey: qk.dashboards.all })
    },
  })
}

export function useDeleteDashboard() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: dashboardsApi.remove, onSuccess: () => qc.invalidateQueries({ queryKey: qk.dashboards.all }) })
}

export function useReorderDashboards() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: dashboardsApi.reorder, onSuccess: (list) => qc.setQueryData(qk.dashboards.all, list) })
}

export function useRestoreDashboards() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: dashboardsApi.restoreDefaults, onSuccess: () => qc.invalidateQueries({ queryKey: qk.dashboards.all }) })
}
