"use client"

/**
 * Analytics platform: typed fetchers + TanStack hooks. The query engine is one endpoint
 * (`POST /analytics/query`), so every chart, KPI and explorer view is just a different `AnalyticsQuery`.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "./client"
import { bookSummarySchema } from "./schemas/book"
import { pageSchema } from "./schemas/common"
import { qk } from "./keys"
import {
  analyticsCatalogSchema,
  analyticsQueryResultSchema,
  analyticsQuerySchema,
  dashboardSchema,
  dashboardsSchema,
  goalsSchema,
  healthReportSchema,
  insightsSchema,
  type AnalyticsQuery,
  type DashboardInput,
  type FilterGroup,
  type GoalsInput,
} from "./schemas/analytics"

/** Drill-down: `POST /analytics/books` returns the usual page of BookSummary. */
export const analyticsBooksSchema = pageSchema(bookSummarySchema)

export const analyticsApi = {
  catalog: (signal?: AbortSignal) => api.get("/analytics/catalog", { schema: analyticsCatalogSchema, signal }),
  query: (query: AnalyticsQuery, signal?: AbortSignal) =>
    api.post("/analytics/query", analyticsQuerySchema.parse(query), { schema: analyticsQueryResultSchema, signal }),
  books: (filter: FilterGroup, paging: { limit: number; offset: number }, signal?: AbortSignal) =>
    api.post("/analytics/books", { filter, ...paging }, { schema: analyticsBooksSchema, signal }),
  insights: (signal?: AbortSignal) => api.get("/analytics/insights", { schema: insightsSchema, signal }),
  health: (signal?: AbortSignal) => api.get("/analytics/health", { schema: healthReportSchema, signal }),
  goals: () => api.get("/analytics/goals", { schema: goalsSchema }),
  putGoals: (goals: GoalsInput) => api.put("/analytics/goals", goals, { schema: goalsSchema }),
}

export const dashboardsApi = {
  list: (signal?: AbortSignal) => api.get("/dashboards", { schema: dashboardsSchema, signal }),
  get: (id: string, signal?: AbortSignal) => api.get(`/dashboards/${encodeURIComponent(id)}`, { schema: dashboardSchema, signal }),
  create: (input: DashboardInput) => api.post("/dashboards", input, { schema: dashboardSchema }),
  update: (id: string, input: DashboardInput) => api.put(`/dashboards/${encodeURIComponent(id)}`, input, { schema: dashboardSchema }),
  remove: (id: string) => api.delete(`/dashboards/${encodeURIComponent(id)}`),
}

const STALE = 60_000

export const useAnalyticsCatalog = () =>
  useQuery({ queryKey: qk.analytics.catalog, queryFn: ({ signal }) => analyticsApi.catalog(signal), staleTime: 30 * 60_000 })

/** Runs one query. Keeps the previous result on screen while a changed query loads (no chart flicker). */
export const useAnalyticsQuery = (query: AnalyticsQuery, options: { enabled?: boolean } = {}) =>
  useQuery({
    queryKey: qk.analytics.query(query),
    queryFn: ({ signal }) => analyticsApi.query(query, signal),
    placeholderData: keepPreviousData,
    staleTime: STALE,
    enabled: options.enabled ?? (query.measures?.length ?? 0) + (query.dimensions?.length ?? 0) > 0,
  })

/** Drill-down: books matching a filter (click a chart mark). */
export const useAnalyticsBooks = (filter: FilterGroup | null, paging = { limit: 50, offset: 0 }) =>
  useQuery({
    queryKey: qk.analytics.books(filter ?? { op: "and", children: [] }, paging),
    queryFn: ({ signal }) => analyticsApi.books(filter ?? { op: "and", children: [] }, paging, signal),
    enabled: filter !== null,
    staleTime: STALE,
  })

export const useInsights = () => useQuery({ queryKey: qk.analytics.insights, queryFn: ({ signal }) => analyticsApi.insights(signal), staleTime: 5 * 60_000 })
export const useAnalyticsHealth = () => useQuery({ queryKey: qk.analytics.health, queryFn: ({ signal }) => analyticsApi.health(signal), staleTime: STALE })
export const useGoals = () => useQuery({ queryKey: qk.analytics.goals, queryFn: analyticsApi.goals })

export function useSaveGoals() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: analyticsApi.putGoals, onSuccess: (g) => qc.setQueryData(qk.analytics.goals, g) })
}

export const useDashboards = () => useQuery({ queryKey: qk.dashboards.all, queryFn: ({ signal }) => dashboardsApi.list(signal), staleTime: STALE })
export const useDashboard = (id: string | undefined) =>
  useQuery({ queryKey: qk.dashboards.detail(id ?? ""), queryFn: ({ signal }) => dashboardsApi.get(id ?? "", signal), enabled: !!id, staleTime: STALE })

export function useCreateDashboard() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: dashboardsApi.create, onSuccess: () => qc.invalidateQueries({ queryKey: qk.dashboards.all }) })
}

export function useUpdateDashboard() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: DashboardInput }) => dashboardsApi.update(id, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.dashboards.all }),
  })
}

export function useDeleteDashboard() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: dashboardsApi.remove, onSuccess: () => qc.invalidateQueries({ queryKey: qk.dashboards.all }) })
}
