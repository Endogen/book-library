/**
 * Public surface of the analytics feature. Everything outside `features/analytics` imports from here.
 * The stylesheet (`analytics.css`) is the one deliberate exception: it is imported by path from the route layout so it stays route-scoped.
 */
export { DashboardPage } from "./dashboard/dashboard-page"
export { ExplorerPage } from "./explorer/explorer-page"
export { GoalsPage } from "./pages/goals-page"
export { HealthPage } from "./pages/health-page"
export { InsightsPage } from "./pages/insights-page"
export { QuickQueryGroup } from "./palette/quick-query"
export { AnalyticsShell } from "./shell/analytics-shell"
