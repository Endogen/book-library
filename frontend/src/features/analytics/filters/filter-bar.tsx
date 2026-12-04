"use client"

import { ListFilter, X } from "lucide-react"
import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { useDebouncedCallback } from "@/hooks/use-debounced-callback"
import type { AnalyticsCatalog, DateRange, FilterCondition, FilterGroup } from "@/lib/api/schemas/analytics"
import { countConditions, flattenConditions } from "@/lib/filters/group"
import { removeAt, buildFieldIndex, conditionText, prune, type FieldMeta } from "../model/filter-model"
import type { CrossFilter } from "../model/cross-filter"
import type { CompareSwitch } from "../model/view-state"
import { useFormatOptions } from "../shell/use-format-options"
import { RuleBuilder } from "./rule-builder"
import { CompareControl, DateRangeControl } from "./range-controls"

export interface FilterBarProps {
  catalog: AnalyticsCatalog | null
  filter: FilterGroup
  onFilter: (filter: FilterGroup) => void
  range: DateRange | null
  defaultRange: DateRange | null | undefined
  onRange: (range: DateRange | null) => void
  compare: CompareSwitch
  onCompare: (compare: CompareSwitch) => void
  cross: CrossFilter[]
  onRemoveCross: (id: string) => void
  onClear: () => void
  /** Dashboard-stored filter, shown as read-only context. */
  stored?: FilterGroup
}

/** Pruning leaves half-typed rules out of the URL but keeps them while the sheet is open. */
function FilterSheet({ catalog, filter, onFilter }: Pick<FilterBarProps, "catalog" | "filter" | "onFilter">) {
  const [draft, setDraft] = useState<FilterGroup>(filter)
  const [open, setOpen] = useState(false)
  const fields = useMemo(() => (catalog ? buildFieldIndex(catalog) : new Map<string, FieldMeta>()), [catalog])
  const active = countConditions(filter)
  const commit = useDebouncedCallback((next: FilterGroup) => onFilter(prune(next)), 350)
  const apply = (next: FilterGroup) => {
    setDraft(next)
    commit(next)
  }
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(filter)
        setOpen(next)
      }}
    >
      <SheetTrigger render={<Button variant="outline" size="sm" className={active ? "border-brass" : undefined} aria-label={`Filters${active ? `, ${active} active` : ""}`} />}>
        <ListFilter aria-hidden="true" />
        Filters
        {active > 0 && <span className="numeric ml-0.5 grid min-w-5 place-items-center bg-brass px-1 text-xs font-semibold text-[#1b1612]">{active}</span>}
      </SheetTrigger>
      <SheetContent side="right" className="gap-3 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="font-display">Filter the whole dashboard</SheetTitle>
          <SheetDescription>Rules apply to every widget. Nest groups to mix “all” and “any”.</SheetDescription>
        </SheetHeader>
        <div className="px-4">{catalog ? <RuleBuilder group={draft} fields={fields} onChange={apply} /> : <p className="text-sm text-muted-foreground">Loading fields…</p>}</div>
        <SheetFooter className="flex-row justify-between">
          <Button variant="ghost" onClick={() => apply({ op: "and", children: [] })} disabled={draft.children.length === 0}>
            Clear all rules
          </Button>
          <Button onClick={() => setOpen(false)}>Done</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

function Chip({ label, onRemove, tone }: { label: string; onRemove: () => void; tone?: "cross" }) {
  return (
    <li className={`inline-flex min-h-7 items-center gap-1 border bg-card pl-2 text-xs touch:min-h-9 ${tone === "cross" ? "border-brass" : "border-border"}`}>
      <span className="max-w-64 truncate" title={label}>
        {label}
      </span>
      <button type="button" aria-label={`Remove filter: ${label}`} onClick={onRemove} className="grid size-6 place-items-center text-muted-foreground hover:text-oxblood touch:size-9">
        <X className="size-3" aria-hidden="true" />
      </button>
    </li>
  )
}

/** Removable chips for each active rule (top level only; nested groups stay in the sheet) and each cross-filter. */
function Chips({ filter, onFilter, fields, cross, onRemoveCross }: { filter: FilterGroup; onFilter: (f: FilterGroup) => void; fields: Map<string, FieldMeta>; cross: CrossFilter[]; onRemoveCross: (id: string) => void }) {
  const top = filter.children.flatMap((node, i) => ("children" in node ? [] : [{ node: node as FilterCondition, i }]))
  const nested = countConditions(filter) - top.length
  const { locale } = useFormatOptions()
  return (
    <ul className="flex flex-wrap items-center gap-1.5" aria-label="Active filters">
      {top.map(({ node, i }) => (
        <Chip key={`${node.field}-${i}`} label={conditionText(node, fields, locale)} onRemove={() => onFilter(removeAt(filter, [i]))} />
      ))}
      {nested > 0 && <li className="text-xs text-muted-foreground">+{nested} in groups</li>}
      {cross.map((c) => (
        <Chip key={c.id} label={c.label} tone="cross" onRemove={() => onRemoveCross(c.id)} />
      ))}
    </ul>
  )
}

/** Global filters for a dashboard: rules, date range, compare switch, and the chips that summarise them. */
export function FilterBar(props: FilterBarProps) {
  const { catalog, filter, onFilter, range, defaultRange, onRange, compare, onCompare, cross, onRemoveCross, onClear } = props
  const fields = useMemo(() => (catalog ? buildFieldIndex(catalog) : new Map<string, FieldMeta>()), [catalog])
  const effective = range ?? defaultRange
  const canCompare = effective !== "all"
  const active = flattenConditions(filter).length + cross.length
  return (
    <div className="space-y-2" role="region" aria-label="Dashboard filters">
      <div className="flex flex-wrap items-center gap-2">
        <FilterSheet catalog={catalog} filter={filter} onFilter={onFilter} />
        <DateRangeControl value={range} fallback={defaultRange} onChange={onRange} />
        <CompareControl value={compare} onChange={onCompare} available={canCompare} />
        {active > 0 && (
          <Button variant="ghost" size="sm" onClick={onClear}>
            Clear filters
          </Button>
        )}
      </div>
      {active > 0 && <Chips filter={filter} onFilter={onFilter} fields={fields} cross={cross} onRemoveCross={onRemoveCross} />}
    </div>
  )
}
