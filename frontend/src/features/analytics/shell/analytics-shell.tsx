"use client"

import { useRoutePath } from "@/hooks/use-route-path"
import { LayoutGrid } from "lucide-react"
import Link from "next/link"
import { useState, type ReactNode } from "react"
import { Suspense } from "@/components/suspense"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { cn } from "@/lib/utils"
import { ManageDashboards } from "../dashboard/manage-dashboards"
import { AnalyticsNav, TOOLS } from "./analytics-nav"

/** Phones and tablets: a tab strip (dashboards sheet + tools) instead of the rail. */
function MobileTabs() {
  const pathname = useRoutePath()
  const [open, setOpen] = useState(false)
  const onTool = TOOLS.some((t) => t.href === pathname)
  return (
    <div className="sticky top-14 z-30 -mx-4 border-b border-border bg-background/95 px-4 backdrop-blur-sm sm:-mx-6 sm:px-6 lg:hidden">
      <div className="flex items-center gap-1 overflow-x-auto py-1.5" role="tablist" aria-label="Analytics sections">
        <Button variant={onTool ? "ghost" : "secondary"} size="sm" role="tab" aria-selected={!onTool} className="shrink-0" onClick={() => setOpen(true)}>
          <LayoutGrid aria-hidden="true" /> Dashboards
        </Button>
        {TOOLS.map((t) => (
          <Link key={t.href} href={t.href} role="tab" aria-selected={pathname === t.href} className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 px-2.5 text-[0.8125rem] font-medium touch:h-10", pathname === t.href ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}>
            <t.icon className="size-3.5" aria-hidden="true" />
            {t.label}
          </Link>
        ))}
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-4/5 gap-2 overflow-y-auto sm:max-w-xs">
          <SheetHeader>
            <SheetTitle className="font-display">Analytics</SheetTitle>
            <SheetDescription>Dashboards and tools</SheetDescription>
          </SheetHeader>
          <div className="px-1">
            <AnalyticsNav onNavigate={() => setOpen(false)} footer={<ManageDashboards onNavigate={() => setOpen(false)} />} />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}

/** `/analytics/*` frame: left rail on desktop, tab strip + sheet below `lg`. */
export function AnalyticsShell({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[1680px] px-4 pt-3 pb-10 sm:px-6 lg:grid lg:grid-cols-[14.5rem_minmax(0,1fr)] lg:gap-8 lg:px-8 lg:pt-6">
      {/* Path-aware navigation reads the URL at request time, so it streams in behind a static placeholder. */}
      <Suspense fallback={<div className="h-12 lg:hidden" aria-hidden="true" />}>
        <MobileTabs />
      </Suspense>
      <aside className="sticky top-[4.5rem] hidden max-h-[calc(100dvh-5.5rem)] self-start overflow-y-auto lg:block">
        <Suspense fallback={<div className="h-64" aria-hidden="true" />}>
          <AnalyticsNav footer={<ManageDashboards />} />
        </Suspense>
      </aside>
      <div className="min-w-0 pt-4 lg:pt-0">{children}</div>
    </div>
  )
}
