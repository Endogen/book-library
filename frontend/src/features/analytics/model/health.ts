import type { HealthCheck, HealthReport, HealthSeverity } from "@/lib/api/schemas/analytics"
import type { DrillScope } from "./drill"

const RANK: Record<HealthSeverity, number> = { critical: 0, warning: 1, info: 2 }

export type ScoreBand = "excellent" | "good" | "fair" | "poor"

export const BAND_LABEL: Record<ScoreBand, string> = { excellent: "Excellent", good: "Good", fair: "Needs tidying", poor: "Needs work" }

/** Words for the score so the gauge never relies on colour alone. */
export function scoreBand(score: number): ScoreBand {
  if (score >= 90) return "excellent"
  if (score >= 75) return "good"
  if (score >= 50) return "fair"
  return "poor"
}

export interface HealthSplit {
  /** Checks with something to fix, most severe first, then most books. */
  failing: HealthCheck[]
  passing: HealthCheck[]
  /** Books affected by at least one check, summed (a book can count twice). */
  issues: number
}

export function splitChecks(checks: HealthCheck[]): HealthSplit {
  const failing = checks.filter((c) => c.count > 0).sort((a, b) => RANK[a.severity] - RANK[b.severity] || b.count - a.count)
  const passing = checks.filter((c) => c.count === 0).sort((a, b) => RANK[a.severity] - RANK[b.severity])
  return { failing, passing, issues: failing.reduce((n, c) => n + c.count, 0) }
}

/** "Fix these N books": the scope listing the check's books, or null for checks without a filter (duplicates, clashes). */
export function fixScope(check: HealthCheck): DrillScope | null {
  return check.filter && check.count > 0 ? { filter: check.filter, dateRange: null, resolved: null } : null
}

export function isAllClear(report: HealthReport): boolean {
  return report.checks.every((c) => c.count === 0)
}

/** Arc length of the gauge for a 0-100 score. */
export const gaugeFraction = (score: number): number => Math.min(1, Math.max(0, score / 100))
