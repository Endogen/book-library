"use client"

import { useRoutePath } from "@/hooks/use-route-path"
import { BookOpen, Gem, HeartPulse, LayoutDashboard, LayoutGrid, Microscope, Sparkles, Target, Users, type LucideIcon } from "lucide-react"
import Link from "next/link"
import { useHydrated } from "@/hooks/use-hydrated"
import { useDashboards } from "@/lib/api/analytics"
import type { Dashboard } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import { dashboardPath, findDashboard } from "./paths"

const DASHBOARD_ICONS: Record<string, LucideIcon> = {
  "layout-dashboard": LayoutDashboard,
  "book-open": BookOpen,
  gem: Gem,
  users: Users,
  "heart-pulse": HeartPulse,
}

export const TOOLS = [
  { href: "/analytics/explore", label: "Explorer", icon: Microscope },
  { href: "/analytics/insights", label: "Insights", icon: Sparkles },
  { href: "/analytics/health", label: "Library health", icon: HeartPulse },
  { href: "/analytics/goals", label: "Goals", icon: Target },
] as const

const ITEM = "flex min-h-10 items-center gap-2.5 border-l-2 border-transparent px-3 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring touch:min-h-11"
const ACTIVE = "border-brass bg-accent/70 font-medium text-foreground"

function useActiveDashboard(list: Dashboard[] | undefined, pathname: string): string | undefined {
  if (!list) return undefined
  if (pathname === "/analytics") return findDashboard(list, undefined)?.id
  return list.find((d) => dashboardPath(d) === pathname)?.id
}

/** Dashboards (from the API, in the owner's order) and the analytics tools: the left rail, also the content of the mobile sheet. */
export function AnalyticsNav({ onNavigate, footer }: { onNavigate?: () => void; footer?: React.ReactNode }) {
  const pathname = useRoutePath()
  // Other parts of the app may already have the list cached; render it only after hydration so server and client HTML agree.
  const data = useDashboards().data
  const hydrated = useHydrated()
  const dashboards = hydrated ? data : undefined
  const active = useActiveDashboard(data, pathname)
  return (
    <nav aria-label="Analytics" className="space-y-5">
      <div>
        <p className="eyebrow mb-1.5 px-3">Dashboards</p>
        <ul>
          {(dashboards ?? []).map((d) => {
            const Icon = DASHBOARD_ICONS[d.icon ?? ""] ?? LayoutGrid
            const current = d.id === active
            return (
              <li key={d.id}>
                <Link href={dashboardPath(d)} onClick={onNavigate} aria-current={current ? "page" : undefined} className={cn(ITEM, current && ACTIVE)}>
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{d.name}</span>
                </Link>
              </li>
            )
          })}
          {!dashboards && [0, 1, 2, 3].map((i) => <li key={i} className="mx-3 my-2 h-5 animate-pulse bg-muted" aria-hidden="true" />)}
        </ul>
        {footer}
      </div>
      <div>
        <p className="eyebrow mb-1.5 px-3">Tools</p>
        <ul>
          {TOOLS.map((t) => {
            const current = pathname === t.href
            return (
              <li key={t.href}>
                <Link href={t.href} onClick={onNavigate} aria-current={current ? "page" : undefined} className={cn(ITEM, current && ACTIVE)}>
                  <t.icon className="size-4 shrink-0" aria-hidden="true" />
                  {t.label}
                </Link>
              </li>
            )
          })}
        </ul>
      </div>
    </nav>
  )
}
