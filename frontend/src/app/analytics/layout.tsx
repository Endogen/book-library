import { Suspense, type ReactNode } from "react"
import "@/features/analytics/analytics.css"
import { AnalyticsShell } from "@/features/analytics/shell/analytics-shell"

/** `/analytics/*`: rail + tabs frame. Pages below read search params, so they stream inside this boundary. */
export default function AnalyticsLayout({ children }: { children: ReactNode }) {
  return (
    <AnalyticsShell>
      <Suspense fallback={<div className="h-64 animate-pulse bg-muted/50" aria-busy="true" aria-label="Loading" />}>{children}</Suspense>
    </AnalyticsShell>
  )
}
