"use client"

import type { Dashboard } from "@/lib/api/schemas/analytics"

/** Title row of a dashboard. Edit-mode controls join it for the owner (see edit-mode.tsx). */
export function DashboardToolbar({ dashboard }: { dashboard: Dashboard }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <p className="eyebrow mb-1">Dashboard</p>
        <h1 className="font-display text-headline leading-tight font-medium">{dashboard.name}</h1>
      </div>
    </div>
  )
}
