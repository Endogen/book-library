"use client"

import { X } from "lucide-react"
import { useMemo, type ReactNode } from "react"
import { Input } from "@/components/ui/input"
import { Select, type SelectOption } from "@/components/ui/select"
import { TIME_GRAINS, type AnalyticsCatalog, type DateRange } from "@/lib/api/schemas/analytics"
import { CompareControl, DateRangeControl } from "../filters/range-controls"
import { RuleBuilder } from "../filters/rule-builder"
import { buildFieldIndex, type FieldMeta } from "../model/filter-model"
import { MAX_GROUP, type ExplorerState } from "../model/explorer-state"

const MAX_MEASURES = 4
const opt = (list: readonly { key: string; label: string }[]): SelectOption[] => list.map((x) => ({ value: x.key, label: x.label }))
const withEmpty = (label: string, list: SelectOption[]): SelectOption[] => [{ value: "", label }, ...list]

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
        <Select aria-label="Add a measure" value="" placeholder="Add a measure…" options={opt(rest)} onValueChange={(key) => key && onChange((s) => ({ ...s, measures: [...s.measures, key] }))} />
      )}
    </Section>
  )
}

/* ------------------------------------------------------------- group by */

function DimensionSelect({ catalog, value, exclude, label, empty, onPick }: { catalog: AnalyticsCatalog; value: string | null; exclude: (string | null)[]; label: string; empty: string; onPick: (key: string | null) => void }) {
  const dimensions = catalog.dimensions.filter((d) => d.key === value || !exclude.includes(d.key))
  return <Select aria-label={label} value={value ?? ""} options={withEmpty(empty, opt(dimensions))} onValueChange={(key) => onPick(key || null)} />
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

const GRAIN_OPTIONS = withEmpty("Automatic", TIME_GRAINS.map((g) => ({ value: g, label: g })))
const SORT_DIRECTIONS: SelectOption[] = [
  { value: "desc", label: "High to low" },
  { value: "asc", label: "Low to high" },
]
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
        <Select className="mt-1" aria-label="Date field" value={state.dateField} options={opt(catalog.dimensions.filter((d) => DATE_FIELDS.includes(d.key)))} onValueChange={(dateField) => onChange((s) => ({ ...s, dateField }))} />
      </label>
      {temporal && (
        <label className="block text-xs text-muted-foreground">
          Group dates by
          <Select className="mt-1" aria-label="Time grain" value={state.grain ?? ""} options={GRAIN_OPTIONS} onValueChange={(grain) => onChange((s) => ({ ...s, grain: (grain || null) as ExplorerState["grain"] }))} />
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
        <Select aria-label="Sort by" value={state.sort?.by ?? ""} options={withEmpty("Default order", opt(keys))} onValueChange={(by) => onChange((s) => ({ ...s, sort: by ? { by, dir: s.sort?.dir ?? "desc" } : null }))} />
        <Select aria-label="Sort direction" disabled={!state.sort} value={state.sort?.dir ?? "desc"} options={SORT_DIRECTIONS} onValueChange={(dir) => onChange((s) => (s.sort ? { ...s, sort: { ...s.sort, dir: dir as "asc" | "desc" } } : s))} />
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
