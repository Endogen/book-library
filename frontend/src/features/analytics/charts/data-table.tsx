"use client"

import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react"
import { useMemo, useState } from "react"
import type { AnalyticsQueryResult, ResultColumn } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import type { BuildOptions } from "../model/chart-data"
import { buildPivot, cellText, columnMax, intensity, nextSort, pageOf, sortedIndexes, type SortState } from "../model/table-model"
import { markProps, useRovingMarks, type ChartInteraction } from "./kit"

/** Bar / wash behind a value; capped so text keeps AA contrast on the card. */
const wash = (t: number, cap = 46) => `color-mix(in oklab, var(--chart-1) ${(t * cap).toFixed(1)}%, transparent)`

const Mark = ({ row, label, interaction, tabbable, className, children }: { row: number; label: string; interaction?: ChartInteraction; tabbable?: boolean; className?: string; children: React.ReactNode }) => {
  const props = markProps(row, label, interaction, tabbable) as Record<string, unknown>
  const { className: markClass, role, ...rest } = props
  if (role === undefined) return <span className={className}>{children}</span>
  return (
    <button type="button" {...rest} className={cn("text-left focus-visible:outline-2 focus-visible:outline-ring", String(markClass ?? ""), className)}>
      {children}
    </button>
  )
}

/* ------------------------------------------------------------------ table */

export interface DataTableProps {
  result: AnalyticsQueryResult
  build: BuildOptions
  pageSize?: number
  /** Show data bars in measure columns. */
  bars?: boolean
  interaction?: ChartInteraction
  label: string
}

function SortHead({ col, sort, onSort }: { col: ResultColumn; sort: SortState | null; onSort: (s: SortState | null) => void }) {
  const active = sort?.key === col.key ? sort : null
  return (
    <th scope="col" aria-sort={active ? (active.dir === "asc" ? "ascending" : "descending") : "none"} className={cn("sticky top-0 z-10 border-b border-rule-strong bg-card p-0 font-medium", col.kind === "measure" && "text-right")}>
      <button type="button" onClick={() => onSort(nextSort(sort, col))} className={cn("inline-flex min-h-9 w-full items-center gap-1 px-2 text-xs tracking-wide text-muted-foreground uppercase hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring touch:min-h-11", col.kind === "measure" && "justify-end")}>
        <span className="truncate">{col.label}</span>
        {active && (active.dir === "asc" ? <ArrowUp className="size-3 shrink-0" aria-hidden /> : <ArrowDown className="size-3 shrink-0" aria-hidden />)}
      </button>
    </th>
  )
}

export function DataTable({ result, build, pageSize = 10, bars = true, interaction, label }: DataTableProps) {
  const [sort, setSort] = useState<SortState | null>(null)
  const [page, setPage] = useState(0)
  const order = useMemo(() => sortedIndexes(result.rows, sort), [result.rows, sort])
  const maxes = useMemo(() => Object.fromEntries(result.columns.filter((c) => c.kind === "measure").map((c) => [c.key, columnMax(result.rows, c.key)])), [result])
  const paging = pageOf(order.length, page, pageSize)
  const onKeyDown = useRovingMarks()
  const firstDim = result.columns.find((c) => c.kind === "dimension")
  return (
    <div className="flex h-full min-h-0 flex-col" onKeyDown={onKeyDown}>
      <div data-fit-body="" className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-sm" aria-label={label}>
          <thead>
            <tr>
              {result.columns.map((c) => (
                <SortHead key={c.key} col={c} sort={sort} onSort={(s) => { setSort(s); setPage(0) }} />
              ))}
            </tr>
          </thead>
          <tbody>
            {order.slice(paging.from, paging.to).map((i, k) => (
              <tr key={i} data-selected={interaction?.selected?.has(i) ? "true" : undefined} className="border-b border-border/70 data-[selected=true]:bg-accent/60 hover:bg-muted/60 touch:h-11">
                {result.columns.map((c) => {
                  const text = cellText(c, result.rows[i][c.key], build)
                  const measure = c.kind === "measure"
                  return (
                    <td key={c.key} className={cn("px-2 py-1.5 align-middle", measure ? "numeric text-right" : "max-w-[18rem] truncate")} style={measure && bars ? { backgroundImage: `linear-gradient(90deg, ${wash(intensity(result.rows[i][c.key], maxes[c.key]), 38)}, ${wash(intensity(result.rows[i][c.key], maxes[c.key]), 38)})`, backgroundSize: `${intensity(result.rows[i][c.key], maxes[c.key]) * 100}% 62%`, backgroundRepeat: "no-repeat", backgroundPosition: "right center" } : undefined} title={text}>
                      {c === firstDim ? (
                        <Mark row={i} label={`${text}`} interaction={interaction} tabbable={k === 0} className="max-w-full truncate">
                          {text}
                        </Mark>
                      ) : (
                        text
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {paging.pages > 1 && (
        <div className="flex items-center justify-between gap-2 border-t border-border pt-1.5 text-xs text-muted-foreground">
          <span className="numeric">
            {paging.from + 1}–{paging.to} of {order.length}
          </span>
          <span className="flex items-center gap-1">
            <button type="button" aria-label="Previous page" disabled={paging.page === 0} onClick={() => setPage(paging.page - 1)} className="grid size-8 place-items-center hover:bg-muted disabled:opacity-40 touch:size-11">
              <ChevronLeft className="size-4" />
            </button>
            <span className="numeric px-1">
              {paging.page + 1} / {paging.pages}
            </span>
            <button type="button" aria-label="Next page" disabled={paging.page >= paging.pages - 1} onClick={() => setPage(paging.page + 1)} className="grid size-8 place-items-center hover:bg-muted disabled:opacity-40 touch:size-11">
              <ChevronRight className="size-4" />
            </button>
          </span>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ pivot */

export interface PivotTableProps {
  result: AnalyticsQueryResult
  build: BuildOptions
  totals?: boolean
  interaction?: ChartInteraction
  label: string
}

export function PivotTable({ result, build, totals = true, interaction, label }: PivotTableProps) {
  const pivot = useMemo(() => buildPivot(result, { ...build, totals }), [result, build, totals])
  const onKeyDown = useRovingMarks()
  if (!pivot) return <p className="p-3 text-sm text-muted-foreground">A pivot needs two group-by fields and a measure.</p>
  const { grid, cell, measure } = pivot
  const fmt = (v: number | null) => cellText(measure, v, build, true)
  const [rowDim, colDim] = result.columns.filter((c) => c.kind === "dimension")
  return (
    <div data-fit-body="" className="h-full overflow-auto" onKeyDown={onKeyDown}>
      <table className="w-full border-collapse text-sm" aria-label={label}>
        <thead>
          <tr>
            <th scope="col" className="sticky top-0 left-0 z-20 border-b border-rule-strong bg-card px-2 py-1.5 text-left text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {rowDim.label} ╲ {colDim.label}
            </th>
            {grid.xs.map((x) => (
              <th key={x.label} scope="col" className="sticky top-0 z-10 border-b border-rule-strong bg-card px-2 py-1.5 text-right text-xs font-medium whitespace-nowrap text-muted-foreground">
                {x.label}
              </th>
            ))}
            {pivot.rowTotals && (
              <th scope="col" className="sticky top-0 z-10 border-b border-l border-rule-strong bg-card px-2 py-1.5 text-right text-xs font-semibold">
                Total
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {grid.ys.map((y, r) => (
            <tr key={y.label} className="border-b border-border/70">
              <th scope="row" className="sticky left-0 z-10 max-w-[12rem] truncate bg-card px-2 py-1.5 text-left font-medium" title={y.label}>
                {y.label}
              </th>
              {cell[r].map((c, x) => (
                <td key={x} className="p-0 text-right" style={{ background: c.value ? wash(intensity(c.value, grid.max), 55) : undefined }}>
                  <Mark row={c.row} label={`${y.label}, ${grid.xs[x].label}: ${fmt(c.value)}`} interaction={interaction} tabbable={r === 0 && x === 0} className="numeric block w-full px-2 py-1.5 text-right touch:py-3">
                    {c.value === null ? <span className="text-muted-foreground">–</span> : fmt(c.value)}
                  </Mark>
                </td>
              ))}
              {pivot.rowTotals && <td className="numeric border-l border-rule-strong px-2 py-1.5 text-right font-semibold">{fmt(pivot.rowTotals[r])}</td>}
            </tr>
          ))}
        </tbody>
        {pivot.colTotals && (
          <tfoot>
            <tr>
              <th scope="row" className="sticky left-0 bg-card px-2 py-1.5 text-left font-semibold">
                Total
              </th>
              {pivot.colTotals.map((t, x) => (
                <td key={x} className="numeric border-t border-rule-strong px-2 py-1.5 text-right font-semibold">
                  {fmt(t)}
                </td>
              ))}
              <td className="numeric border-t border-l border-rule-strong px-2 py-1.5 text-right font-semibold">{fmt(pivot.grand)}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}
