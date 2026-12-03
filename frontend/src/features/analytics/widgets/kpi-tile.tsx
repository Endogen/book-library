"use client"

import { ArrowDown, ArrowUp, CircleCheck, Minus } from "lucide-react"
import type { AnalyticsQueryResult, CompareMode, Measure } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import { Sparkline } from "../charts/sparkline"
import { measureColumns } from "../model/chart-data"
import { deltaView, formatValue, type Localization } from "../model/format"
import { COMPARE_LABEL } from "./chart-body"

export interface KpiProps {
  result: AnalyticsQueryResult
  polarity: Measure["polarity"]
  compare?: CompareMode | null
  /** Trend values for the sparkline (null while loading). */
  spark?: (number | null)[] | null
  /** The widget counts books with something missing: zero means all clear. */
  issue?: boolean
  /** Opens the list of books behind the number. */
  onOpen?: (event: { x: number; y: number }) => void
  label: string
  /** The owner's currency and locale (`useFormatOptions`). */
  format?: Localization
}

const TONE = { good: "text-success", bad: "text-oxblood", neutral: "text-muted-foreground" } as const
const ICON = { up: ArrowUp, down: ArrowDown, flat: Minus } as const

function Delta({ result, polarity, compare, key_, locale }: { result: AnalyticsQueryResult; polarity: Measure["polarity"]; compare?: CompareMode | null; key_: string; locale?: string }) {
  const view = deltaView(result.comparison?.delta[key_], polarity, locale)
  if (!view) return null
  const Icon = ICON[view.direction]
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-xs">
      <span className={cn("numeric inline-flex items-center gap-0.5 font-semibold", TONE[view.tone])} aria-label={`${view.direction === "up" ? "Up" : view.direction === "down" ? "Down" : "Unchanged"} ${view.text}`}>
        <Icon className="size-3.5" aria-hidden="true" />
        {view.text}
      </span>
      {compare && <span className="text-muted-foreground">vs {COMPARE_LABEL[compare]}</span>}
    </p>
  )
}

interface Reading {
  value: string
  raw: unknown
  key: string
}

function readKpi(result: AnalyticsQueryResult, format?: Localization): Reading {
  const measure = measureColumns(result)[0]
  const raw = measure ? (result.rows[0]?.[measure.key] ?? result.totals[measure.key]) : undefined
  return { value: formatValue(raw, measure?.format, format), raw, key: measure?.key ?? "" }
}

function AllClear() {
  return (
    <p className="flex items-center gap-1.5 text-sm font-medium text-success">
      <CircleCheck className="size-4" aria-hidden="true" />
      All clear
      <span className="font-normal text-muted-foreground">· nothing to fix</span>
    </p>
  )
}

function Figure({ value, spark, clear }: { value: string; spark?: (number | null)[] | null; clear: boolean }) {
  return (
    <div className="flex min-w-0 items-end justify-between gap-2">
      <p className={cn("numeric font-display text-3xl leading-none font-medium tracking-tight @[12rem]:text-[2.25rem]", clear && "text-success")}>{value}</p>
      {!clear && spark && <Sparkline values={spark} className="mb-0.5 hidden shrink-0 @[14rem]:block" />}
    </div>
  )
}

const TILE = "flex h-full min-h-0 flex-col justify-center gap-2 text-left"

/** One big number with change versus the compared period and a sparkline. */
export function KpiTile({ result, polarity, compare, spark, issue, onOpen, label, format }: KpiProps) {
  const { value, raw, key } = readKpi(result, format)
  const clear = issue === true && raw === 0
  const body = (
    <>
      <Figure value={clear ? "0" : value} spark={spark} clear={clear} />
      {clear ? <AllClear /> : <Delta result={result} polarity={polarity} compare={compare} key_={key} locale={format?.locale} />}
    </>
  )
  if (onOpen && !clear && typeof raw === "number" && raw > 0) {
    return (
      <button type="button" aria-label={`${label}: ${value}. Show the books`} onClick={(e) => onOpen({ x: e.clientX, y: e.clientY })} className={cn(TILE, "w-full hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring")}>
        {body}
      </button>
    )
  }
  return (
    <div className={TILE} role="group" aria-label={`${label}: ${clear ? "all clear" : value}`}>
      {body}
    </div>
  )
}
