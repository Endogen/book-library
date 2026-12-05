"use client"

import { Search } from "lucide-react"
import { useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useDebouncedCallback } from "@/hooks/use-debounced-callback"
import { useAuth, useFacets } from "@/lib/api/hooks"
import { BINDINGS, CONDITIONS, RARITIES, READ_STATUSES } from "@/lib/api/schemas/common"
import { humanize, type BookFilters, type FlagField, type MultiField } from "@/lib/filters/codec"
import { cn } from "@/lib/utils"

interface Option {
  value: string
  label: string
  count?: number
}

const toOptions = (values: readonly string[]): Option[] => values.map((value) => ({ value, label: humanize(value) }))

/** Selected options first (always visible), then the rest, truncated unless expanded or searching. */
export function visibleOptions(options: Option[], selected: string[], query: string, expanded: boolean, initialVisible: number) {
  const matching = options.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()))
  const ordered = [...matching.filter((o) => selected.includes(o.value)), ...matching.filter((o) => !selected.includes(o.value))]
  const limit = expanded || query ? ordered.length : Math.max(initialVisible, selected.length)
  return { visible: ordered.slice(0, limit), total: matching.length }
}

function LinkButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mt-1.5 px-1 text-xs font-medium text-brass-text underline-offset-4 hover:underline touch:min-h-11">
      {children}
    </button>
  )
}

function OptionRow({ option, checked, onToggle }: { option: Option; checked: boolean; onToggle: () => void }) {
  return (
    <li>
      <Label className="min-h-8 cursor-pointer gap-2.5 px-1 py-1 font-normal hover:bg-accent/60 touch:min-h-11">
        <Checkbox checked={checked} onCheckedChange={onToggle} />
        <span className="min-w-0 flex-1 truncate">{option.label}</span>
        {option.count !== undefined && <span className="numeric text-xs text-muted-foreground">{option.count}</span>}
      </Label>
    </li>
  )
}

function FacetSearch({ title, value, onChange }: { title: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative mb-2">
      <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input aria-label={`Filter ${title.toLowerCase()}`} value={value} onChange={(e) => onChange(e.target.value)} placeholder={`Find ${title.toLowerCase()}…`} className="h-8 pl-7 text-sm" />
    </div>
  )
}

function FacetToggles({ hidden, canCollapse, onExpand, onCollapse }: { hidden: number; canCollapse: boolean; onExpand: () => void; onCollapse: () => void }) {
  if (hidden > 0) return <LinkButton onClick={onExpand}>Show {hidden} more</LinkButton>
  return canCollapse ? <LinkButton onClick={onCollapse}>Show fewer</LinkButton> : null
}

function FacetLegend({ title, count }: { title: string; count: number }) {
  return (
    <legend className="eyebrow mb-3 flex w-full items-center justify-between">
      <span>{title}</span>
      {count > 0 && <span className="numeric text-brass-text">{count}</span>}
    </legend>
  )
}

function FacetGroup({
  title,
  options,
  selected,
  onToggle,
  searchable = false,
  initialVisible = 6,
}: {
  title: string
  options: Option[]
  selected: string[]
  onToggle: (value: string) => void
  searchable?: boolean
  initialVisible?: number
}) {
  const [query, setQuery] = useState("")
  const [expanded, setExpanded] = useState(false)
  if (options.length === 0) return null
  const { visible, total } = visibleOptions(options, selected, query, expanded, initialVisible)
  const hidden = total - visible.length
  const canCollapse = expanded && !query && total > initialVisible
  return (
    <fieldset className="border-b border-border py-4 first:pt-0 last:border-b-0">
      <FacetLegend title={title} count={selected.length} />
      {searchable && options.length > initialVisible && <FacetSearch title={title} value={query} onChange={setQuery} />}
      <ul className="space-y-0.5">
        {visible.map((o) => (
          <OptionRow key={o.value} option={o} checked={selected.includes(o.value)} onToggle={() => onToggle(o.value)} />
        ))}
      </ul>
      <FacetToggles hidden={hidden} canCollapse={canCollapse} onExpand={() => setExpanded(true)} onCollapse={() => setExpanded(false)} />
    </fieldset>
  )
}

/** A visitor cannot filter by a digital copy or a loan: the backend would not tell them which books have one. */
const OWNER_ONLY_FLAGS: ReadonlySet<FlagField> = new Set(["has_file", "on_loan"])

const FLAGS: { key: FlagField; label: string }[] = [
  { key: "signed", label: "Signed copy" },
  { key: "first_edition", label: "First edition" },
  { key: "has_file", label: "Has digital copy" },
  { key: "on_loan", label: "On loan" },
]

function RatingMin({ value, onChange }: { value: number | undefined; onChange: (v: number | undefined) => void }) {
  return (
    <fieldset className="border-b border-border py-4">
      <legend className="eyebrow mb-3">Minimum rating</legend>
      <div className="flex gap-1" role="radiogroup" aria-label="Minimum rating">
        {[0, 1, 2, 3, 4].map((n) => {
          const active = (value ?? 0) === n
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(n === 0 ? undefined : n)}
              className={cn(
                "numeric h-8 flex-1 border text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring touch:h-11",
                active ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card hover:bg-accent",
              )}
            >
              {n === 0 ? "Any" : `${n}+`}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

/** How long a number box waits after the last keystroke before it writes the URL. */
export const NUMBER_COMMIT_DELAY_MS = 400

const parseNumber = (v: string) => (v === "" ? undefined : Number(v))
const formatNumber = (v: number | undefined) => (v === undefined ? "" : String(v))

/**
 * A number box backed by the URL. Writing the URL is a transition that re-renders the server page, so the box keeps
 * its own text (a value straight from the URL would be stale for a moment and React would snap keystrokes back),
 * writes the URL debounced (and at once on blur), and only takes the URL's value while you are not typing in it.
 */
function UrlNumberInput({ label, placeholder, value, onCommit }: { label: string; placeholder: string; value: number | undefined; onCommit: (v?: number) => void }) {
  const [text, setText] = useState(() => formatNumber(value))
  const [focused, setFocused] = useState(false)
  const [seen, setSeen] = useState(value)
  const [dirty, setDirty] = useState(false)
  if (seen !== value) {
    setSeen(value)
    if (!focused) setText(formatNumber(value))
  }
  // Reads this render's text and dirty flag, so a timer that fires after a blur already committed does nothing.
  const flush = () => {
    if (!dirty) return
    setDirty(false)
    onCommit(parseNumber(text))
  }
  const debouncedFlush = useDebouncedCallback(flush, NUMBER_COMMIT_DELAY_MS)
  const onChange = (raw: string) => {
    setText(raw)
    setDirty(true)
    debouncedFlush()
  }
  const onBlur = () => {
    setFocused(false)
    flush()
  }
  return (
    <Input
      type="number"
      inputMode="numeric"
      min={0}
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onFocus={() => setFocused(true)}
      onBlur={onBlur}
      onChange={(e) => onChange(e.target.value)}
      className="numeric h-8"
    />
  )
}

function NumberRange({ title, min, max, onMin, onMax }: { title: string; min?: number; max?: number; onMin: (v?: number) => void; onMax: (v?: number) => void }) {
  return (
    <fieldset className="border-b border-border py-4 last:border-b-0">
      <legend className="eyebrow mb-3">{title}</legend>
      <div className="flex items-center gap-2">
        <UrlNumberInput label={`${title} from`} placeholder="From" value={min} onCommit={onMin} />
        <span aria-hidden="true" className="text-muted-foreground">–</span>
        <UrlNumberInput label={`${title} to`} placeholder="To" value={max} onCommit={onMax} />
      </div>
    </fieldset>
  )
}

/** All facet controls. Used in the desktop sidebar and inside the mobile filter drawer. */
export function FilterPanel({ filters, onChange }: { filters: BookFilters; onChange: (next: BookFilters) => void }) {
  const { authenticated } = useAuth()
  const flags = FLAGS.filter((f) => authenticated || !OWNER_ONLY_FLAGS.has(f.key))
  const facets = useFacets().data
  const toggle = (key: MultiField) => (value: string) => {
    const has = filters[key].includes(value)
    onChange({ ...filters, [key]: has ? filters[key].filter((v) => v !== value) : [...filters[key], value] })
  }
  const asOptions = (list: { value: string; count: number }[] | undefined): Option[] => (list ?? []).map((f) => ({ value: f.value, label: f.value, count: f.count }))
  const set = <K extends keyof BookFilters>(key: K, value: BookFilters[K] | undefined) => {
    const next = { ...filters }
    if (value === undefined) delete next[key]
    else next[key] = value as BookFilters[K]
    onChange(next)
  }
  return (
    <div>
      <FacetGroup title="Reading" options={toOptions(READ_STATUSES)} selected={filters.read_status} onToggle={toggle("read_status")} />
      <FacetGroup title="Rarity" options={toOptions(RARITIES)} selected={filters.rarity} onToggle={toggle("rarity")} />
      <FacetGroup title="Tags" options={asOptions(facets?.tags)} selected={filters.tag} onToggle={toggle("tag")} searchable />
      <FacetGroup title="Categories" options={asOptions(facets?.categories)} selected={filters.category} onToggle={toggle("category")} searchable />
      <FacetGroup title="Authors" options={asOptions(facets?.authors)} selected={filters.author} onToggle={toggle("author")} searchable />
      <FacetGroup title="Condition" options={toOptions(CONDITIONS)} selected={filters.condition} onToggle={toggle("condition")} />
      <FacetGroup title="Binding" options={toOptions(BINDINGS)} selected={filters.binding} onToggle={toggle("binding")} />
      <FacetGroup title="Language" options={asOptions(facets?.languages)} selected={filters.language} onToggle={toggle("language")} />
      <RatingMin value={filters.rating_min} onChange={(v) => set("rating_min", v)} />
      <NumberRange title="Pages" min={filters.pages_min} max={filters.pages_max} onMin={(v) => set("pages_min", v)} onMax={(v) => set("pages_max", v)} />
      <NumberRange title="Year published" min={filters.year_min} max={filters.year_max} onMin={(v) => set("year_min", v)} onMax={(v) => set("year_max", v)} />
      <fieldset className="py-4">
        <legend className="eyebrow mb-3">Collector</legend>
        <ul className="space-y-0.5">
          {flags.map((f) => (
            <li key={f.key}>
              <Label className="min-h-8 cursor-pointer gap-2.5 px-1 py-1 font-normal hover:bg-accent/60 touch:min-h-11">
                <Checkbox checked={!!filters[f.key]} onCheckedChange={(c) => set(f.key, c ? true : undefined)} />
                {f.label}
              </Label>
            </li>
          ))}
        </ul>
      </fieldset>
    </div>
  )
}
