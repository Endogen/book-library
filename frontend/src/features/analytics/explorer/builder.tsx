"use client"

import { X } from "lucide-react"
import { useMemo, type ReactNode } from "react"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { TIME_GRAINS, type AnalyticsCatalog, type DateRange } from "@/lib/api/schemas/analytics"
import { cn } from "@/lib/utils"
import { CompareControl, DateRangeControl } from "../filters/range-controls"
import { RuleBuilder } from "../filters/rule-builder"
import { buildFieldIndex, type FieldMeta } from "../model/filter-model"
import { MAX_GROUP, type ExplorerState } from "../model/explorer-state"

const MAX_MEASURES = 4
const SELECT = "w-full [&_select]:h-9 touch:[&_select]:h-11"

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
      <legend className="eyebrow float-left mb-1 w-full">{title}</legend>
      {hint && <p className="clear-both -mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      <div className="clear-both space-y-2">{children}</div>
    </fieldset>
  )
}

interface BuilderProps {
  catalog: AnalyticsCatalog
  state: ExplorerState
  onChange: (next: ExplorerState | ((s: ExplorerState) => ExplorerState), coalesce?: string) => void
}

/* ------------------------------------------------------------- measures */

function Measures({ catalog, state, onChange }: BuilderProps) {
  const rest = catalog.measures.filter((m) => !state.measures.includes(m.key))
  const label = (key: string) => catalog.measures.find((m) => m.key === key)?.label ?? key
  return (
    <Section title="Measures" hint="What to count or add up. Up to four.">
      <ul className="flex flex-wrap gap-1.5" aria-label="Selected measures">
        {state.measures.map((m) => (
          <li key={m} className="inline-flex min-h-8 items-center gap-1 border border-brass/70 bg-card pl-2 text-sm touch:min-h-10">
            {label(m)}
            <button type="button" aria-label={`Remove ${label(m)}`} disabled={state.measures.length === 1} onClick={() => onChange((s) => ({ ...s, measures: s.measures.filter((x) => x !== m) }))} className="grid size-7 place-items-center text-muted-foreground hover:text-oxblood disabled:opacity-30 touch:size-10">
              <X className="size-3" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {state.measures.length < MAX_MEASURES && rest.length > 0 && (
        <NativeSelect className={SELECT} aria-label="Add a measure" value="" onChange={(e) => e.target.value && onChange((s) => ({ ...s, measures: [...s.measures, e.target.value] }))}>
          <NativeSelectOption value="">Add a measure…</NativeSelectOption>
          {rest.map((m) => (
            <NativeSelectOption key={m.key} value={m.key}>
              {m.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
    </Section>
  )
}

/* ------------------------------------------------------------- group by */

function DimensionSelect({ catalog, value, exclude, label, empty, onPick }: { catalog: AnalyticsCatalog; value: string | null; exclude: (string | null)[]; label: string; empty: string; onPick: (key: string | null) => void }) {
  return (
    <NativeSelect className={SELECT} aria-label={label} value={value ?? ""} onChange={(e) => onPick(e.target.value || null)}>
      <NativeSelectOption value="">{empty}</NativeSelectOption>
      {catalog.dimensions
        .filter((d) => d.key === value || !exclude.includes(d.key))
        .map((d) => (
          <NativeSelectOption key={d.key} value={d.key}>
            {d.label}
          </NativeSelectOption>
        ))}
    </NativeSelect>
  )
}

function GroupBy({ catalog, state, onChange }: BuilderProps) {
  const [first = null, second = null] = state.group
  const set = (index: number, key: string | null) =>
    onChange((s) => {
      const group = [...s.group]
      if (key) group[index] = key
      else group.splice(index, MAX_GROUP)
      return { ...s, group: group.filter(Boolean), split: group.length ? s.split : null }
    })
  return (
    <Section title="Group by" hint="One field makes the categories; a second splits each category.">
      <DimensionSelect catalog={catalog} value={first} exclude={[second, state.split]} label="Group by" empty="Nothing (a single number)" onPick={(k) => set(0, k)} />
      {first && <DimensionSelect catalog={catalog} value={second} exclude={[first, state.split]} label="Then group by" empty="No second field" onPick={(k) => set(1, k)} />}
      {first && !second && <DimensionSelect catalog={catalog} value={state.split} exclude={[first]} label="Split by (series)" empty="No split" onPick={(k) => onChange((s) => ({ ...s, split: k }))} />}
    </Section>
  )
}

/* ----------------------------------------------------------------- time */

const DATE_FIELDS = ["added_at", "bought_at", "started_at", "finished_at"]

function Time({ catalog, state, onChange }: BuilderProps) {
  const temporal = [...state.group, state.split].some((k) => catalog.dimensions.find((d) => d.key === k)?.type === "temporal")
  const range: DateRange | null = state.range
  return (
    <Section title="Time">
      <div className="flex flex-wrap items-center gap-2">
        <DateRangeControl value={range} fallback={null} onChange={(r) => onChange((s) => ({ ...s, range: r, compare: r && r !== "all" ? s.compare : null }))} />
        <CompareControl value={state.compare} onChange={(c) => onChange((s) => ({ ...s, compare: c === "none" ? null : c }))} available={!!range && range !== "all"} />
      </div>
      <label className="block text-xs text-muted-foreground">
        Range applies to
        <NativeSelect className={cn(SELECT, "mt-1")} aria-label="Date field" value={state.dateField} onChange={(e) => onChange((s) => ({ ...s, dateField: e.target.value }))}>
          {catalog.dimensions
            .filter((d) => DATE_FIELDS.includes(d.key))
            .map((d) => (
              <NativeSelectOption key={d.key} value={d.key}>
                {d.label}
              </NativeSelectOption>
            ))}
        </NativeSelect>
      </label>
      {temporal && (
        <label className="block text-xs text-muted-foreground">
          Group dates by
          <NativeSelect className={cn(SELECT, "mt-1")} aria-label="Time grain" value={state.grain ?? ""} onChange={(e) => onChange((s) => ({ ...s, grain: (e.target.value || null) as ExplorerState["grain"] }))}>
            <NativeSelectOption value="">Automatic</NativeSelectOption>
            {TIME_GRAINS.map((g) => (
              <NativeSelectOption key={g} value={g}>
                {g}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      )}
    </Section>
  )
}

/* ---------------------------------------------------------- sort + limit */

function SortLimit({ catalog, state, onChange }: BuilderProps) {
  const keys = [...state.measures, ...state.group].map((k) => ({ key: k, label: catalog.measures.find((m) => m.key === k)?.label ?? catalog.dimensions.find((d) => d.key === k)?.label ?? k }))
  return (
    <Section title="Sort and limit">
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <NativeSelect className={SELECT} aria-label="Sort by" value={state.sort?.by ?? ""} onChange={(e) => onChange((s) => ({ ...s, sort: e.target.value ? { by: e.target.value, dir: s.sort?.dir ?? "desc" } : null }))}>
          <NativeSelectOption value="">Default order</NativeSelectOption>
          {keys.map((k) => (
            <NativeSelectOption key={k.key} value={k.key}>
              {k.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect className="[&_select]:h-9 touch:[&_select]:h-11" aria-label="Sort direction" disabled={!state.sort} value={state.sort?.dir ?? "desc"} onChange={(e) => onChange((s) => (s.sort ? { ...s, sort: { ...s.sort, dir: e.target.value as "asc" | "desc" } } : s))}>
          <NativeSelectOption value="desc">High to low</NativeSelectOption>
          <NativeSelectOption value="asc">Low to high</NativeSelectOption>
        </NativeSelect>
      </div>
      <label className="block text-xs text-muted-foreground">
        Show at most
        <Input type="number" min={1} max={1000} inputMode="numeric" aria-label="Row limit" value={state.limit ?? ""} placeholder="all" onChange={(e) => onChange((s) => ({ ...s, limit: e.target.value ? Math.min(1000, Math.max(1, Math.floor(Number(e.target.value)))) : null }), "limit")} className="mt-1 h-9 touch:h-11" />
      </label>
    </Section>
  )
}

/* ------------------------------------------------------------------- all */

/** Point-and-click query builder: every control edits the same ExplorerState the URL and the query JSON are derived from. */
export function Builder(props: BuilderProps) {
  const { catalog, state, onChange } = props
  const fields = useMemo<Map<string, FieldMeta>>(() => buildFieldIndex(catalog), [catalog])
  return (
    <div className="space-y-4">
      <Measures {...props} />
      <GroupBy {...props} />
      <Time {...props} />
      <Section title="Filters">
        <RuleBuilder group={state.filter} fields={fields} onChange={(filter) => onChange((s) => ({ ...s, filter }), "filter")} />
      </Section>
      <SortLimit {...props} />
    </div>
  )
}
