"use client"

import { ArrowUpRight, CircleAlert, CircleCheck, Info, OctagonAlert, type LucideIcon } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { EmptyState } from "@/components/codex/EmptyState"
import { Button } from "@/components/ui/button"
import { useHydrated } from "@/hooks/use-hydrated"
import { useAnalyticsHealth, useDashboards } from "@/lib/api/analytics"
import type { HealthCheck, HealthReport, HealthSeverity } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import { BAND_LABEL, fixScope, gaugeFraction, isAllClear, scoreBand, splitChecks, type ScoreBand } from "../model/health"
import { DrillSheet } from "../drill/drill-sheet"
import type { BookListRequest } from "../widgets/host"
import { dashboardPath } from "../shell/paths"
import { PageHeader, PageSkeleton } from "./page-header"

const BAND_TEXT: Record<ScoreBand, string> = { excellent: "text-success", good: "text-success", fair: "text-brass-text", poor: "text-oxblood" }

const SEVERITY: Record<HealthSeverity, { icon: LucideIcon; label: string; tone: string }> = {
  critical: { icon: OctagonAlert, label: "Critical", tone: "text-oxblood" },
  warning: { icon: CircleAlert, label: "Warning", tone: "text-brass-text" },
  info: { icon: Info, label: "Note", tone: "text-muted-foreground" },
}

const R = 70
const ARC = Math.PI * R

/** Half-ring gauge. The number and the band word carry the meaning; the stroke colour only reinforces it. */
function ScoreGauge({ score }: { score: number }) {
  const band = scoreBand(score)
  return (
    <figure className="flex flex-col items-center" aria-label={`Library health score ${score} out of 100: ${BAND_LABEL[band]}`}>
      <svg viewBox="0 0 180 104" className="w-56 max-w-full" role="img" aria-hidden="true">
        <path d="M 20 90 A 70 70 0 0 1 160 90" fill="none" strokeWidth="12" className="stroke-border" />
        <path d="M 20 90 A 70 70 0 0 1 160 90" fill="none" strokeWidth="12" strokeDasharray={`${ARC * gaugeFraction(score)} ${ARC}`} className={cn("a-gauge stroke-current", BAND_TEXT[band])} />
        {[0, 25, 50, 75, 100].map((t) => {
          const a = Math.PI * (1 - t / 100)
          return <line key={t} x1={90 + (R - 11) * Math.cos(a)} y1={90 - (R - 11) * Math.sin(a)} x2={90 + (R - 17) * Math.cos(a)} y2={90 - (R - 17) * Math.sin(a)} className="stroke-muted-foreground" strokeWidth="1" />
        })}
      </svg>
      <p className="-mt-14 font-display text-5xl leading-none font-medium numeric">{score}</p>
      <figcaption className={cn("mt-2 text-sm font-medium", BAND_TEXT[band])}>{BAND_LABEL[band]}</figcaption>
    </figure>
  )
}

function CheckRow({ check, onFix }: { check: HealthCheck; onFix: (r: BookListRequest) => void }) {
  const s = SEVERITY[check.severity]
  const Icon = s.icon
  const scope = fixScope(check)
  return (
    <li className="a-fade border border-border bg-card p-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <Icon className={cn("mt-0.5 size-4 shrink-0", s.tone)} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-sm leading-snug font-medium">
            {check.label} <span className={cn("ml-1 text-xs font-normal", s.tone)}>{s.label}</span>
          </h3>
          <p className="mt-0.5 text-sm text-muted-foreground">{check.description}</p>
          {check.examples.length > 0 && (
            <p className="mt-1.5 text-xs text-muted-foreground">
              <span className="eyebrow mr-1.5">For example</span>
              {check.examples.slice(0, 3).join(" · ")}
              {check.count > 3 ? " …" : ""}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <span className="numeric font-display text-2xl leading-none font-medium" aria-label={`${check.count} books`}>
            {check.count}
          </span>
          {scope ? (
            <Button variant="outline" size="sm" className="touch:min-h-11" onClick={() => onFix({ title: check.label, scope })}>
              Fix these {check.count} {check.count === 1 ? "book" : "books"} <ArrowUpRight aria-hidden="true" />
            </Button>
          ) : (
            <span className="max-w-40 text-right text-xs text-muted-foreground">Review in the collection by title or barcode.</span>
          )}
        </div>
      </div>
    </li>
  )
}

function AllClear({ report, dashboardHref }: { report: HealthReport; dashboardHref: string | null }) {
  return (
    <div role="status" className="flex flex-col items-center gap-2 border border-border bg-card px-4 py-10 text-center">
      <CircleCheck className="size-8 text-success" aria-hidden="true" />
      <h2 className="font-display text-title font-medium">All clear</h2>
      <p className="max-w-md text-sm text-muted-foreground">
        All {report.checks.length} checks pass across {report.total_books} {report.total_books === 1 ? "book" : "books"}. No duplicates, bad barcodes or missing details to fix.
      </p>
      {dashboardHref && (
        <Link href={dashboardHref} className="text-sm font-medium text-brass-text underline-offset-2 hover:underline">
          See the Library Health dashboard
        </Link>
      )}
    </div>
  )
}

function Passing({ checks }: { checks: HealthCheck[] }) {
  if (checks.length === 0) return null
  return (
    <details className="border border-border bg-card">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-3 text-sm font-medium">
        <CircleCheck className="size-4 text-success" aria-hidden="true" />
        {checks.length} passing {checks.length === 1 ? "check" : "checks"}
      </summary>
      <ul className="divide-y divide-border border-t border-border">
        {checks.map((c) => (
          <li key={c.key} className="px-3 py-2 text-sm">
            <span className="font-medium">{c.label}</span> <span className="text-muted-foreground">· {c.description}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}

function Report({ report }: { report: HealthReport }) {
  const dashboards = useDashboards().data
  const healthDash = dashboards?.find((d) => d.slug === "health")
  const dashboardHref = healthDash ? dashboardPath(healthDash) : null
  const [fix, setFix] = useState<BookListRequest | null>(null)
  const { failing, passing, issues } = splitChecks(report.checks)
  const score = Math.round(report.score ?? (isAllClear(report) ? 100 : 0))
  if (isAllClear(report)) return <AllClear report={report} dashboardHref={dashboardHref} />
  return (
    <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="space-y-3 self-start border border-border bg-card p-4 text-center lg:sticky lg:top-20">
        <ScoreGauge score={score} />
        <p className="text-sm text-muted-foreground">
          <span className="numeric font-medium text-foreground">{issues}</span> {issues === 1 ? "issue" : "issues"} in {failing.length} {failing.length === 1 ? "check" : "checks"} across <span className="numeric">{report.total_books}</span> books.
        </p>
        {dashboardHref && (
          <Link href={dashboardHref} className="inline-flex min-h-6 items-center text-sm font-medium text-brass-text underline-offset-2 hover:underline touch:min-h-11">
            Library Health dashboard
          </Link>
        )}
      </aside>
      <div className="min-w-0 space-y-3">
        <ul className="space-y-2" aria-label="Checks that need attention">
          {failing.map((c) => (
            <CheckRow key={c.key} check={c} onFix={setFix} />
          ))}
        </ul>
        <Passing checks={passing} />
      </div>
      <DrillSheet request={fix} onClose={() => setFix(null)} />
    </div>
  )
}

/** `/analytics/health`: the data-quality score, each check with examples, and a one-click list of the books to fix. */
export function HealthPage() {
  const hydrated = useHydrated()
  const health = useAnalyticsHealth()
  let body = <PageSkeleton label="Loading library health" />
  if (hydrated && health.isError) body = <EmptyState role="alert" title="Library health is unavailable" description="The checks did not load. Reload to try again." />
  else if (hydrated && health.data) body = <Report report={health.data} />
  return (
    <div className="space-y-5">
      <PageHeader title="Library health" description="Missing covers, bad barcodes, duplicate entries: the small gaps that make a library harder to trust. Each check links to the books it found." />
      {body}
    </div>
  )
}
