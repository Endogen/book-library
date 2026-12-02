"use client"

import { ArrowUpRight, CircleCheck, Info, Lightbulb, TriangleAlert, TrendingUp, type LucideIcon } from "lucide-react"
import Link from "next/link"
import { useInsights } from "@/lib/api/analytics"
import type { Insight, InsightSeverity } from "@/lib/api/schemas/analytics"
import { drilldownHref } from "@/lib/filters/group"
import { cn } from "@/lib/utils"
import { Sparkline } from "../charts/sparkline"

/** Shape + colour per severity, so the meaning never relies on colour alone. */
const SEVERITY: Record<InsightSeverity, { icon: LucideIcon; stripe: string; text: string; label: string }> = {
  info: { icon: Info, stripe: "bg-[var(--chart-axis)]", text: "text-muted-foreground", label: "Note" },
  positive: { icon: TrendingUp, stripe: "bg-success", text: "text-success", label: "Good news" },
  attention: { icon: Lightbulb, stripe: "bg-brass", text: "text-brass-text", label: "Worth a look" },
  warning: { icon: TriangleAlert, stripe: "bg-oxblood", text: "text-oxblood", label: "Needs attention" },
}

export function InsightCard({ insight, className }: { insight: Insight; className?: string }) {
  const s = SEVERITY[insight.severity]
  const Icon = s.icon
  const href = insight.filter ? drilldownHref(insight.filter) : null
  return (
    <article className={cn("relative flex min-w-0 gap-3 border border-border bg-card p-3 pl-4", className)} aria-label={`${s.label}: ${insight.title}`}>
      <span aria-hidden="true" className={cn("absolute inset-y-0 left-0 w-1", s.stripe)} />
      <Icon className={cn("mt-0.5 size-4 shrink-0", s.text)} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <h3 className="font-display text-sm leading-snug font-medium">{insight.title}</h3>
        {insight.text && <p className="mt-0.5 text-sm text-muted-foreground">{insight.text}</p>}
        {href && (
          <Link href={href} className="mt-1.5 inline-flex min-h-6 items-center gap-0.5 text-xs font-medium text-brass-text underline-offset-2 hover:underline touch:min-h-11">
            Open in collection <ArrowUpRight className="size-3" aria-hidden="true" />
          </Link>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end justify-between gap-1">
        {insight.value !== null && insight.value !== undefined && <span className="numeric font-display text-xl leading-none font-medium">{insight.value}</span>}
        {insight.spark && insight.spark.length > 1 && <Sparkline values={insight.spark} width={64} height={22} />}
      </div>
    </article>
  )
}

function NoInsights({ health }: { health: boolean }) {
  return health ? (
    <p role="status" className="flex items-center gap-2 p-2 text-sm font-medium text-success">
      <CircleCheck className="size-4" aria-hidden="true" /> All clear
      <span className="font-normal text-muted-foreground">· no data-quality issues to report</span>
    </p>
  ) : (
    <p className="p-2 text-sm text-muted-foreground">Nothing notable right now. Insights appear as your library grows.</p>
  )
}

export interface InsightListProps {
  kinds?: string[]
  limit?: number
  columns?: boolean
}

/** Insight cards from the engine's feed, optionally narrowed to some kinds. */
export function InsightList({ kinds, limit = 6, columns = true }: InsightListProps) {
  const { data, isPending, isError } = useInsights(24)
  if (isPending) return <div className="h-24 animate-pulse bg-muted/60" aria-busy="true" />
  if (isError) return <p className="text-sm text-muted-foreground">Insights could not be loaded.</p>
  const items = data.items.filter((i) => !kinds?.length || kinds.includes(i.kind)).slice(0, limit)
  if (items.length === 0) return <NoInsights health={kinds?.length === 1 && kinds[0] === "health"} />
  return (
    <ul className={cn("grid gap-2", columns && "@md:grid-cols-2")}>
      {items.map((i) => (
        <li key={i.id} className="a-fade">
          <InsightCard insight={i} className="h-full" />
        </li>
      ))}
    </ul>
  )
}
