"use client"

import { CalendarRange, GitCompareArrows } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import type { DatePreset, DateRange } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import type { CompareSwitch } from "../model/view-state"

export const PRESET_LABELS: Record<DatePreset, string> = {
  last_30d: "Last 30 days",
  last_90d: "Last 90 days",
  last_12m: "Last 12 months",
  ytd: "Year to date",
  all: "All time",
}

const PRESETS = Object.keys(PRESET_LABELS) as DatePreset[]

export function rangeLabel(range: DateRange | null | undefined): string {
  if (!range) return "Dashboard default"
  return typeof range === "string" ? PRESET_LABELS[range] : `${range.from} → ${range.to}`
}

interface RangeProps {
  /** Range from the URL (null = follow the dashboard). */
  value: DateRange | null
  /** What "dashboard default" resolves to, shown as the hint. */
  fallback: DateRange | null | undefined
  onChange: (range: DateRange | null) => void
}

function CustomRange({ value, onChange }: Pick<RangeProps, "value" | "onChange">) {
  const current = value && typeof value === "object" ? value : { from: "", to: "" }
  const [from, setFrom] = useState(current.from)
  const [to, setTo] = useState(current.to)
  const valid = !!from && !!to && from <= to
  return (
    <form
      className="mt-2 space-y-2 border-t border-border pt-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) onChange({ from, to })
      }}
    >
      <p className="eyebrow">Custom range</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-muted-foreground">
          From
          <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="mt-1 h-9 touch:h-11" />
        </label>
        <label className="text-xs text-muted-foreground">
          To
          <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="mt-1 h-9 touch:h-11" />
        </label>
      </div>
      <Button type="submit" size="sm" disabled={!valid} className="w-full">
        Apply range
      </Button>
    </form>
  )
}

/** Date range presets plus a custom window; "Dashboard default" returns to what the dashboard stores. */
export function DateRangeControl({ value, fallback, onChange }: RangeProps) {
  const [open, setOpen] = useState(false)
  const pick = (range: DateRange | null) => {
    onChange(range)
    setOpen(false)
  }
  const label = value ? rangeLabel(value) : fallback ? rangeLabel(fallback) : "Widget ranges"
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="outline" size="sm" aria-label={`Date range: ${label}`} className={cn(value && "border-brass")} />}>
        <CalendarRange aria-hidden="true" />
        <span className="max-w-40 truncate">{label}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <ul className="space-y-0.5" aria-label="Date range presets">
          <li>
            <RangeOption selected={value === null} onClick={() => pick(null)} hint={fallback ? rangeLabel(fallback) : "each widget's own"}>
              Dashboard default
            </RangeOption>
          </li>
          {PRESETS.map((p) => (
            <li key={p}>
              <RangeOption selected={value === p} onClick={() => pick(p)}>
                {PRESET_LABELS[p]}
              </RangeOption>
            </li>
          ))}
        </ul>
        <CustomRange key={typeof value === "object" && value ? `${value.from}${value.to}` : "none"} value={value} onChange={pick} />
      </PopoverContent>
    </Popover>
  )
}

function RangeOption({ selected, onClick, hint, children }: { selected: boolean; onClick: () => void; hint?: string; children: string }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={cn("flex min-h-9 w-full items-center justify-between px-2 text-left text-sm hover:bg-accent touch:min-h-11", selected && "bg-accent font-medium")}>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </button>
  )
}

interface CompareProps {
  value: CompareSwitch
  onChange: (value: CompareSwitch) => void
  /** Comparison needs a bounded date range. */
  available: boolean
}

const COMPARE_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Compare: as designed" },
  { value: "none", label: "Compare: off" },
  { value: "previous_period", label: "vs previous period" },
  { value: "previous_year", label: "vs previous year" },
]

export function CompareControl({ value, onChange, available }: CompareProps) {
  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">Compare to an earlier period</span>
      <GitCompareArrows className="pointer-events-none absolute left-2.5 z-10 size-3.5 text-muted-foreground" aria-hidden="true" />
      <NativeSelect
        size="sm"
        className={cn("[&_select]:h-8 [&_select]:pl-8 touch:[&_select]:h-10", value && value !== "none" && "[&_select]:border-brass")}
        value={value ?? ""}
        disabled={!available}
        title={available ? undefined : "Choose a date range (not all time) to compare periods"}
        onChange={(e) => onChange(e.target.value === "" ? null : (e.target.value as CompareSwitch))}
      >
        {COMPARE_OPTIONS.map((o) => (
          <NativeSelectOption key={o.value} value={o.value}>
            {o.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  )
}
