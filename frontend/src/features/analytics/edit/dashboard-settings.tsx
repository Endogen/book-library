"use client"

import { SlidersHorizontal } from "lucide-react"
import { useMemo } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import type { AnalyticsCatalog, Dashboard, DateRange, FilterGroup } from "@/lib/api/schemas/analytics"
import { DateRangeControl } from "../filters/range-controls"
import { RuleBuilder } from "../filters/rule-builder"
import { buildFieldIndex } from "../model/filter-model"

interface Props {
  dashboard: Dashboard
  catalog: AnalyticsCatalog | null
  onFilter: (filter: FilterGroup) => void
  onRange: (range: DateRange | null) => void
}

/** What every widget of the dashboard inherits: a stored filter and a default date range. Viewers can add to them, not remove them. */
export function DashboardSettings({ dashboard, catalog, onFilter, onRange }: Props) {
  const fields = useMemo(() => (catalog ? buildFieldIndex(catalog) : null), [catalog])
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <SlidersHorizontal aria-hidden="true" /> Dashboard settings
      </DialogTrigger>
      <DialogContent className="max-h-[88dvh] gap-4 overflow-y-auto overflow-x-hidden sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-display">Dashboard settings</DialogTitle>
          <DialogDescription>These apply to every widget on “{dashboard.name}”. Viewers can narrow further with the filter bar, but not remove them.</DialogDescription>
        </DialogHeader>
        <section className="space-y-2">
          <h3 className="eyebrow">Default date range</h3>
          <DateRangeControl value={dashboard.date_range ?? null} fallback={null} onChange={onRange} />
          <p className="text-xs text-muted-foreground">Widgets with their own range keep it; the rest use this one.</p>
        </section>
        <section className="space-y-2">
          <h3 className="eyebrow">Always filter to</h3>
          {fields ? <RuleBuilder group={dashboard.global_filter} fields={fields} onChange={onFilter} /> : <p className="text-sm text-muted-foreground">Loading fields…</p>}
        </section>
      </DialogContent>
    </Dialog>
  )
}
