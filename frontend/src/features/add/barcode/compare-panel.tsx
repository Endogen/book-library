"use client"

import { Check, CircleAlert, CircleSlash, Loader2, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useLengthUnit } from "@/hooks/use-length-unit"
import { formatDimensions } from "@/lib/dimensions"
import { cn } from "@/lib/utils"
import { COMPARE_FIELDS, comparisonKey, differingFields, fieldOptions, providerLabel, wholesaleProvider, type CompareField, type FieldOption } from "./candidates"
import type { CandidateSession } from "./use-candidate-session"
import type { BarcodeLookup } from "@/lib/api/schemas/lookup"

type ProviderResult = BarcodeLookup["results"][number]

function ProviderBadge({ name }: { name: string }) {
  return <span className="small-caps border border-brass/50 bg-brass/10 px-1.5 py-px text-[0.625rem] tracking-wider text-brass-text">{name}</span>
}

function SizeText({ value }: { value: Parameters<typeof formatDimensions>[0] }) {
  const [unit] = useLengthUnit()
  return <span className="numeric">{formatDimensions(value, unit)}</span>
}

function OptionBody({ field, option }: { field: CompareField; option: FieldOption }) {
  const { value } = option
  if (field === "cover_url" && typeof value === "string") {
    // eslint-disable-next-line @next/next/no-img-element -- remote provider cover; not proxied through next/image
    return <img src={value} alt="" loading="lazy" className="h-24 w-16 bg-muted object-cover shadow-paper" />
  }
  if (Array.isArray(value)) return <span>{value.join(", ")}</span>
  if (typeof value === "object") return <SizeText value={value} />
  return <span className={cn(field === "summary" && "line-clamp-3")}>{String(value)}</span>
}

interface FieldRowProps {
  field: CompareField
  label: string
  options: FieldOption[]
  chosen: string | undefined
  differs: boolean
  names: Record<string, string>
  onPick: (provider: string) => void
}

function FieldRow({ field, label, options, chosen, differs, names, onPick }: FieldRowProps) {
  const single = options.length === 1
  return (
    <div className={cn("border-b border-border py-3 last:border-b-0", differs && "bg-brass/[0.06]")} data-field={field} data-differs={differs || undefined}>
      <div className="mb-2 flex items-center gap-2 px-1">
        <h3 className="eyebrow">{label}</h3>
        {differs && <span className="border border-brass bg-brass/15 px-1.5 py-px text-[0.625rem] font-semibold tracking-wide text-brass-text uppercase">Differs</span>}
      </div>
      <div role={single ? undefined : "radiogroup"} aria-label={single ? undefined : `${label}: choose a source`} className={cn("grid gap-2", !single && "sm:grid-cols-2 xl:grid-cols-3")}>
        {options.map((option) => {
          const selected = option.providers.includes(chosen ?? "")
          const badges = option.providers.map((p) => <ProviderBadge key={p} name={providerLabel(p, names)} />)
          if (single)
            return (
              <div key={comparisonKey(field, option.value)} className="flex flex-wrap items-start justify-between gap-2 px-1 text-sm">
                <div className="min-w-0 flex-1">
                  <OptionBody field={field} option={option} />
                </div>
                <div className="flex flex-wrap gap-1">{badges}</div>
              </div>
            )
          return (
            <button
              key={comparisonKey(field, option.value)}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onPick(selected ? (chosen as string) : option.providers[0])}
              className={cn(
                "chamfer chamfer-tr relative flex min-h-12 flex-col items-start gap-2 border bg-card p-3 text-left text-sm outline-none transition-colors [--chamfer:8px] focus-visible:ring-2 focus-visible:ring-ring",
                selected ? "border-brass bg-brass/10 shadow-[inset_0_0_0_1px_var(--brass)]" : "border-border hover:bg-accent",
              )}
            >
              <span className="w-full min-w-0">
                <OptionBody field={field} option={option} />
              </span>
              <span className="flex flex-wrap gap-1">{badges}</span>
              {selected && <Check className="absolute top-2 right-2 size-4 text-brass-text" aria-hidden="true" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

type ChipState = "hit" | "miss" | "fail" | "loading" | "idle"

const CHIP_STYLE: Record<ChipState, string> = {
  hit: "border-forest/50 bg-forest/10",
  fail: "border-destructive/40 bg-destructive/5 text-muted-foreground",
  miss: "border-border text-muted-foreground",
  idle: "border-dashed border-border text-muted-foreground",
  loading: "border-border text-muted-foreground",
}
const CHIP_ICON = { hit: Check, fail: CircleAlert, miss: CircleSlash, loading: Loader2, idle: null } as const
const CHIP_ICON_STYLE: Record<ChipState, string> = { hit: "text-forest dark:text-success", fail: "text-destructive", miss: "", idle: "", loading: "animate-spin" }

function chipState(result: ProviderResult | undefined, comparing: boolean): ChipState {
  if (!result) return comparing ? "loading" : "idle"
  if (result.candidate) return "hit"
  return result.ok ? "miss" : "fail"
}

function chipNote(state: ChipState, error: string | null | undefined): string {
  const notes: Record<ChipState, string> = { hit: " found it", miss: " has no record", fail: ` failed: ${error ?? "unknown error"}`, loading: " loading", idle: " not asked yet" }
  return notes[state]
}

function ProviderChip({ label, isDefault, result, comparing, providerKey }: { label: string; isDefault: boolean; result: ProviderResult | undefined; comparing: boolean; providerKey: string }) {
  const state = chipState(result, comparing)
  const Icon = CHIP_ICON[state]
  return (
    <li
      title={result?.error ?? (state === "miss" ? "No record of this code" : undefined)}
      data-provider={providerKey}
      data-state={state}
      className={cn("inline-flex min-h-9 items-center gap-1.5 border px-2.5 py-1 text-sm", CHIP_STYLE[state])}
    >
      {Icon && <Icon className={cn("size-3.5", CHIP_ICON_STYLE[state])} aria-hidden="true" />}
      <span>{label}</span>
      {isDefault && <span className="small-caps text-[0.625rem] text-brass-text">default</span>}
      <span className="sr-only">{chipNote(state, result?.error)}</span>
    </li>
  )
}

function ProviderStatus({ session }: { session: CandidateSession }) {
  const { results, configured, names, defaultProvider, comparing } = session
  const byKey = new Map(results.map((r) => [r.provider, r]))
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Providers">
      {configured.map((p) => (
        <ProviderChip key={p.key} providerKey={p.key} label={providerLabel(p.key, names)} isDefault={p.key === defaultProvider} result={byKey.get(p.key)} comparing={comparing} />
      ))}
    </ul>
  )
}

function FailureNotes({ session }: { session: CandidateSession }) {
  const { failed, names } = session
  if (failed.length === 0) return null
  return (
    <ul className="space-y-1 text-sm text-muted-foreground" aria-label="Provider problems">
      {failed.map((f) => (
        <li key={f.provider} className="flex gap-2">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          <span>
            <strong className="font-medium text-foreground">{providerLabel(f.provider, names)}</strong> could not answer{f.error ? `: ${f.error}` : "."}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Provider status chips, per-field comparison with cherry-picking, and calm notes about providers that failed. */
export function ComparePanel({ session }: { session: CandidateSession }) {
  const { entries, choice, dispatch, names, configured, compareAll, comparing } = session
  const differing = new Set(differingFields(entries))
  const wholesale = wholesaleProvider(entries, choice)
  const canCompare = configured.length > 1 && !compareAll
  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="eyebrow">Where the data comes from</h2>
          {canCompare && (
            <Button type="button" variant="secondary" size="sm" onClick={session.requestAll} disabled={comparing}>
              <Sparkles aria-hidden="true" /> Compare all providers
            </Button>
          )}
        </div>
        <ProviderStatus session={session} />
        <FailureNotes session={session} />
      </div>

      {entries.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 border-y border-border py-3" role="group" aria-label="Use everything from one provider">
          <span className="text-sm text-muted-foreground">Take everything from</span>
          {entries.map((e) => (
            <Button key={e.provider} type="button" size="sm" variant={wholesale === e.provider ? "default" : "outline"} aria-pressed={wholesale === e.provider} onClick={() => dispatch({ type: "all", provider: e.provider, entries })}>
              {providerLabel(e.provider, names)}
            </Button>
          ))}
        </div>
      )}

      <div className="border border-border bg-card px-3">
        {COMPARE_FIELDS.map(({ key, label }) => {
          const options = fieldOptions(key, entries)
          if (options.length === 0) return null
          return <FieldRow key={key} field={key} label={label} options={options} chosen={choice[key]} differs={differing.has(key)} names={names} onPick={(provider) => dispatch({ type: "pick", field: key, provider })} />
        })}
      </div>
    </div>
  )
}
