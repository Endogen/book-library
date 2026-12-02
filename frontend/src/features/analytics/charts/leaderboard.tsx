"use client"

import type { ReactNode } from "react"
import { useAnalyticsBooks, type BooksRequest } from "@/lib/api/analytics"
import { BookCover } from "@/components/codex"
import { cn } from "@/lib/utils"
import type { Rank } from "../model/table-model"
import { markProps, useRovingMarks, type ChartInteraction } from "./kit"

export interface LeaderboardProps {
  ranks: Rank[]
  fmt: (v: number | null) => string
  measureLabel: string
  interaction?: ChartInteraction
  /** Leading visual of a row (cover thumbnail). */
  lead?: (rank: Rank) => ReactNode
  label: string
}

/** Ranked list with inline bars. Rows are marks: click filters, arrows move between rows. */
export function Leaderboard({ ranks, fmt, measureLabel, interaction, lead, label }: LeaderboardProps) {
  const onKeyDown = useRovingMarks()
  return (
    <ol className="h-full space-y-0.5 overflow-y-auto pr-1" aria-label={label} onKeyDown={onKeyDown}>
      {ranks.map((r, k) => {
        const { className: markClass, role, ...rest } = markProps(r.row, `${r.rank}. ${r.label}: ${fmt(r.value)} ${measureLabel}`, interaction, k === 0) as Record<string, unknown>
        const Row = role ? "button" : "div"
        return (
          <li key={r.row} className="a-fade" style={{ ["--i" as string]: k }}>
            <Row
              {...(role ? { type: "button" } : {})}
              {...rest}
              className={cn("relative grid min-h-10 w-full grid-cols-[1.5rem_auto_1fr_auto] items-center gap-x-2 px-1.5 py-1 text-left text-sm focus-visible:outline-2 focus-visible:outline-ring touch:min-h-11", role ? "hover:bg-muted" : "", String(markClass ?? ""))}
            >
              <span className="numeric text-right text-xs text-muted-foreground">{r.rank}</span>
              <span className="flex w-0 items-center overflow-visible empty:hidden [&:not(:empty)]:w-auto">{lead?.(r)}</span>
              <span className="min-w-0">
                <span className="block truncate font-medium">{r.label}</span>
                <span aria-hidden="true" className="mt-1 block h-1.5 bg-muted">
                  <span className="a-grow-x block h-full bg-[var(--chart-1)]" style={{ width: `${Math.max(2, r.share * 100)}%`, ["--i" as string]: k }} />
                </span>
              </span>
              <span className="numeric pl-2 text-right font-medium">{fmt(r.value)}</span>
            </Row>
          </li>
        )
      })}
    </ol>
  )
}

/** Cover of the first book that matches the row's filter (authors, series, publishers ...). Loads lazily, one tiny request each. */
export function RowCover({ request, fallback }: { request: Omit<BooksRequest, "limit" | "offset"> | null; fallback: string }) {
  const { data } = useAnalyticsBooks(request, { limit: 1, offset: 0 })
  const book = data?.items[0]
  return (
    <span className="block h-10 w-7 shrink-0 overflow-hidden">
      {book ? <BookCover book={book} alt="" sizes="28px" elevation="none" className="h-full w-full" /> : <span aria-hidden className="block h-full w-full bg-muted" title={fallback} />}
    </span>
  )
}
