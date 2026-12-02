"use client"

import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/native-select"
import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"

/** A ruled block inside a panel: small-caps title, optional description, then the controls. */
export function FieldGroup({ title, description, children, className }: { title: string; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("grid grid-cols-1 gap-3 border-b border-border pb-6 last:border-b-0 last:pb-0", className)}>
      <header>
        <h3 className="font-display text-base font-medium">{title}</h3>
        {description && <p className="mt-0.5 max-w-prose text-sm text-muted-foreground">{description}</p>}
      </header>
      {children}
    </section>
  )
}

interface SaveBarProps {
  dirty: boolean
  pending: boolean
  onSave: () => void
  onReset: () => void
  label?: string
}

export function SaveBar({ dirty, pending, onSave, onReset, label = "Save changes" }: SaveBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <Button type="button" disabled={!dirty || pending} onClick={onSave}>
        {pending && <Spinner />} {label}
      </Button>
      <Button type="button" variant="ghost" disabled={!dirty || pending} onClick={onReset}>
        Discard
      </Button>
      <span className="text-xs text-muted-foreground" aria-live="polite">
        {dirty ? "Unsaved changes" : "Everything is saved"}
      </span>
    </div>
  )
}

/** Native select sized for touch. */
export function FieldSelect({ className, ...props }: React.ComponentProps<typeof NativeSelect>) {
  return (
    <NativeSelect
      className={cn("w-full max-w-xs [&_select]:h-9 [&_select]:bg-paper-raised [&_select]:text-base md:[&_select]:text-sm touch:[&_select]:h-11", className)}
      {...props}
    />
  )
}

export interface Choice<T extends string> {
  value: T
  label: string
  hint?: string
  glyph?: ReactNode
}

/** Radio cards: a native radio group (arrow keys, form semantics) dressed as ruled tiles. */
export function ChoiceGroup<T extends string>({ name, label, value, options, onChange, className }: { name: string; label: string; value: T; options: readonly Choice<T>[]; onChange: (value: T) => void; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("grid grid-cols-1 gap-2 sm:grid-cols-3", className)}>
      {options.map((option) => {
        const checked = option.value === value
        return (
          <label
            key={option.value}
            className={cn(
              "flex min-h-11 cursor-pointer items-center gap-3 border bg-paper-raised p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
              checked ? "border-brass bg-accent shadow-[inset_3px_0_0_var(--brass)]" : "border-input hover:bg-accent/60",
            )}
          >
            <input type="radio" name={name} value={option.value} checked={checked} onChange={() => onChange(option.value)} className="sr-only" />
            {option.glyph}
            <span className="min-w-0">
              <span className="block text-sm font-medium">{option.label}</span>
              {option.hint && <span className="block text-xs text-muted-foreground">{option.hint}</span>}
            </span>
          </label>
        )
      })}
    </div>
  )
}
