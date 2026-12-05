"use client"

import { useId } from "react"
import { Ribbon } from "@/components/codex/Ribbon"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { WISH_PRIORITIES, type WishPriority } from "@/lib/api/schemas"
import { currencyOptions } from "@/lib/currencies"
import { cn } from "@/lib/utils"
import { PRIORITY_HINTS, PRIORITY_LABELS, type WishTerms } from "./model"

/** The bookmark a priority hangs on its cover: oxblood for "buy when you see it", brass for "wanted", none for "someday". */
export const PRIORITY_RIBBON: Record<WishPriority, "oxblood" | "brass" | null> = { high: "oxblood", medium: "brass", low: null }

/** Three ruled tiles (a native radio group: arrow keys work), each with its ribbon. */
export function PriorityPicker({ value, onChange }: { value: WishPriority; onChange: (p: WishPriority) => void }) {
  const name = useId()
  return (
    <fieldset className="min-w-0">
      <legend className="eyebrow mb-2">Priority</legend>
      <div className="grid grid-cols-3 gap-2">
        {WISH_PRIORITIES.map((p) => {
          const checked = p === value
          const ribbon = PRIORITY_RIBBON[p]
          return (
            <label
              key={p}
              className={cn(
                "relative flex min-h-14 cursor-pointer flex-col justify-center border bg-paper-raised py-2 pr-2 pl-8 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring dark:bg-card",
                checked ? "border-brass bg-accent shadow-[inset_0_-2px_0_var(--brass)]" : "border-input hover:bg-accent/60",
              )}
            >
              <input type="radio" name={name} value={p} checked={checked} onChange={() => onChange(p)} className="sr-only" />
              <span aria-hidden="true" className="absolute top-0 left-2.5">
                {ribbon ? <Ribbon tone={ribbon} length={22} /> : <span className="block h-px w-[18px] bg-rule-strong" />}
              </span>
              <span className="text-sm font-medium">{PRIORITY_LABELS[p]}</span>
              <span className="text-xs text-muted-foreground">{PRIORITY_HINTS[p]}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

interface MoneyFieldProps {
  label: string
  hint?: string
  amount: string
  currency: string
  onAmount: (v: string) => void
  onCurrency: (v: string) => void
  invalid?: boolean
  error?: string | null
}

/** Amount + currency on one line (the amount takes a comma or a point). */
export function MoneyField({ label, hint, amount, currency, onAmount, onCurrency, invalid, error }: MoneyFieldProps) {
  const id = useId()
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="eyebrow block">
        {label}
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={amount}
          onChange={(e) => onAmount(e.target.value)}
          aria-invalid={invalid || undefined}
          aria-describedby={hint || error ? `${id}-hint` : undefined}
          className="numeric min-w-0 flex-1"
        />
        <Select aria-label={`${label}: currency`} value={currency} options={currencyOptions(currency)} onValueChange={onCurrency} className="w-24 shrink-0" />
      </div>
      {(hint || error) && (
        <p id={`${id}-hint`} className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")}>
          {error ?? hint}
        </p>
      )}
    </div>
  )
}

export function NoteField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="eyebrow block">
        Note <span className="font-normal normal-case tracking-normal text-muted-foreground">(optional)</span>
      </label>
      <Textarea id={id} rows={2} maxLength={2000} placeholder="Which edition, where to look, who recommended it" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

/** The wish-specific part of the add and edit forms. */
export function WishTermsFields({ terms, onChange, targetError }: { terms: WishTerms; onChange: (t: WishTerms) => void; targetError?: string | null }) {
  const set = <K extends keyof WishTerms>(key: K, value: WishTerms[K]) => onChange({ ...terms, [key]: value })
  return (
    <div className="space-y-4">
      <PriorityPicker value={terms.priority} onChange={(p) => set("priority", p)} />
      <MoneyField
        label="I'd pay up to"
        hint="Optional. The list marks the book once a price reaches it."
        amount={terms.target}
        currency={terms.currency}
        onAmount={(v) => set("target", v)}
        onCurrency={(v) => set("currency", v)}
        invalid={!!targetError}
        error={targetError}
      />
      <NoteField value={terms.notes} onChange={(v) => set("notes", v)} />
    </div>
  )
}
