import type { Dashboard } from "@/lib/api/schemas/analytics"

/** First path segments that belong to analytics tools, never to a dashboard. */
export const RESERVED_SEGMENTS = ["explore", "health", "insights", "goals"] as const

/** URL of a dashboard: its slug when it has a free one, otherwise its id (the seed "health" dashboard uses its id). */
export function dashboardPath(d: Pick<Dashboard, "id" | "slug">): string {
  const slug = d.slug && !(RESERVED_SEGMENTS as readonly string[]).includes(d.slug) ? d.slug : d.id
  return `/analytics/${slug}`
}

/** Finds a dashboard by slug or id; no key means the default one (then the first). */
export function findDashboard<T extends Pick<Dashboard, "id" | "slug" | "is_default">>(list: T[], key: string | undefined): T | undefined {
  if (key) return list.find((d) => d.slug === key || d.id === key)
  return list.find((d) => d.is_default) ?? list[0]
}
