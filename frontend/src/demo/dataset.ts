import dashboards from "../../fixtures/analytics/snapshots/dashboards.json" with { type: "json" }
import { generateBooks } from "../../fixtures/generate"

/** The library every visitor starts with: the twelve hand-written fixture books plus generated ones. */
export const DEMO_BOOK_COUNT = 36
export const demoBooks = () => generateBooks(DEMO_BOOK_COUNT)

/**
 * A static export can only serve pages it rendered at build time, so what a visitor creates gets an id from a
 * fixed pool of pre-rendered routes (`/books/new-1`, `/analytics/board-1`, ...). When a pool runs out the demo says so.
 */
export const NEW_BOOK_SLOTS = 24
export const NEW_DASHBOARD_SLOTS = 8

const slots = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}-${i + 1}`)

export const newBookIds = () => slots("new", NEW_BOOK_SLOTS)
export const newDashboardIds = () => slots("board", NEW_DASHBOARD_SLOTS)

/** Every `[id]` the export renders: the starting books and the pool. */
export const bookParams = () => [...demoBooks().map((b) => b.id), ...newBookIds()].map((id) => ({ id }))

/** Every `[dashboardId]`: built-ins by slug (the app links them that way) and by id, plus the pool. */
export const dashboardParams = () =>
  [...dashboards.flatMap((d) => [d.slug, d.id]), ...newDashboardIds()].filter((key): key is string => typeof key === "string").map((dashboardId) => ({ dashboardId }))
