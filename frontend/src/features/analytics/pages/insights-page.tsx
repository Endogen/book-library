"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useMemo, type CSSProperties } from "react"
import { EmptyState } from "@/components/codex/EmptyState"
import { useHydrated } from "@/hooks/use-hydrated"
import { useInsights } from "@/lib/api/analytics"
import type { Insight } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import { kindsOf, kindLabel, narrowByKind } from "../model/insights"
import { InsightCard } from "../widgets/insight-cards"
import { PageHeader, PageSkeleton } from "./page-header"

function KindFilter({ kinds, items, active, onPick }: { kinds: string[]; items: Insight[]; active: string | null; onPick: (k: string | null) => void }) {
  const chip = (on: boolean) => cn("inline-flex h-8 items-center gap-1.5 border px-2.5 text-sm touch:h-11", on ? "border-brass bg-accent font-medium" : "border-border hover:bg-muted")
  return (
    <div role="group" aria-label="Filter by kind" className="flex flex-wrap gap-1.5">
      <button type="button" aria-pressed={active === null} className={chip(active === null)} onClick={() => onPick(null)}>
        All <span className="numeric text-xs text-muted-foreground">{items.length}</span>
      </button>
      {kinds.map((k) => (
        <button key={k} type="button" aria-pressed={active === k} className={chip(active === k)} onClick={() => onPick(active === k ? null : k)}>
          {kindLabel(k)} <span className="numeric text-xs text-muted-foreground">{items.filter((i) => i.kind === k).length}</span>
        </button>
      ))}
    </div>
  )
}

function Feed({ items }: { items: Insight[] }) {
  const params = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  const kinds = useMemo(() => kindsOf(items), [items])
  const active = params.get("kind")
  const shown = narrowByKind(items, active)
  const pick = (k: string | null) => {
    const next = new URLSearchParams(params.toString())
    if (k) next.set("kind", k)
    else next.delete("kind")
    router.replace(next.size ? `${pathname}?${next.toString()}` : pathname, { scroll: false })
  }
  return (
    <div className="space-y-4">
      <KindFilter kinds={kinds} items={items} active={active} onPick={pick} />
      <ul className="grid gap-2 lg:grid-cols-2" aria-label="Insights">
        {shown.map((i, n) => (
          <li key={i.id} className="a-fade" style={{ "--i": n } as CSSProperties}>
            <InsightCard insight={i} className="h-full" />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** `/analytics/insights`: the engine's plain-language findings about the library, filterable by kind. */
export function InsightsPage() {
  const hydrated = useHydrated()
  const insights = useInsights(50)
  const items = hydrated ? insights.data?.items : undefined
  let body = <PageSkeleton label="Loading insights" />
  if (hydrated && insights.isError) body = <EmptyState role="alert" title="Insights are unavailable" description="They did not load. Reload to try again." />
  else if (items && items.length === 0) body = <EmptyState title="Nothing notable yet" description="Insights appear as your library grows: reading pace, collection mix, value changes and data-quality notes." />
  else if (items) body = <Feed items={items} />
  return (
    <div className="space-y-5">
      <PageHeader title="Insights" description="What stands out in the library right now, written out. Each finding links to the books behind it." />
      {body}
    </div>
  )
}
