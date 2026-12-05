"use client"

import { createContext, useContext, useId, type ReactNode } from "react"
import { Controller, useFormContext } from "react-hook-form"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import type { BookFormValues } from "./model"

/** Where pre-filled values came from (provider labels), shown as small provenance badges until edited. */
const ProvenanceContext = createContext<Partial<Record<keyof BookFormValues, string>>>({})
export const ProvenanceProvider = ProvenanceContext.Provider

type Name = keyof BookFormValues

function useFieldError(name: Name): string | undefined {
  const { formState } = useFormContext<BookFormValues>()
  const error = formState.errors[name]
  return typeof error?.message === "string" ? error.message : undefined
}

function Provenance({ name }: { name: Name }) {
  const provenance = useContext(ProvenanceContext)
  const { formState } = useFormContext<BookFormValues>()
  const from = provenance[name]
  if (!from || formState.dirtyFields[name]) return null
  return <span className="small-caps ml-2 border border-brass/60 bg-brass/10 px-1.5 py-px text-[0.625rem] tracking-wider text-brass-text">{from}</span>
}

interface ShellProps {
  name: Name
  label: string
  htmlFor: string
  hint?: ReactNode
  required?: boolean
  className?: string
  children: ReactNode
  errorId: string
  /** A message of the field's own (shown instead of the schema's), e.g. one that speaks the unit being typed. */
  message?: string
}

export function FieldShell({ name, label, htmlFor, hint, required, className, children, errorId, message }: ShellProps) {
  const schemaError = useFieldError(name)
  const error = schemaError && message ? message : schemaError
  return (
    <div className={cn("min-w-0 space-y-1.5", className)} data-field={name}>
      <Label htmlFor={htmlFor} className="text-[0.8125rem] font-medium">
        {label}
        {required && <span aria-hidden="true" className="ml-0.5 text-destructive">*</span>}
        <Provenance name={name} />
      </Label>
      {children}
      {error ? (
        <p id={errorId} role="alert" className="text-[0.8125rem] text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={errorId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

interface TextFieldProps {
  name: Name
  label: string
  hint?: ReactNode
  required?: boolean
  type?: "text" | "date" | "url"
  inputMode?: "text" | "numeric" | "decimal" | "url" | "search"
  placeholder?: string
  autoComplete?: string
  className?: string
  mono?: boolean
  maxLength?: number
  suffix?: ReactNode
}

export function TextField({ name, label, hint, required, type = "text", inputMode, placeholder, autoComplete = "off", className, mono, maxLength, suffix }: TextFieldProps) {
  const { register } = useFormContext<BookFormValues>()
  const id = useId()
  const error = useFieldError(name)
  const input = (
    <Input
      id={id}
      type={type}
      inputMode={inputMode}
      autoComplete={autoComplete}
      placeholder={placeholder}
      maxLength={maxLength}
      aria-invalid={error ? true : undefined}
      aria-describedby={error || hint ? `${id}-note` : undefined}
      className={cn("touch:h-12", mono && "font-mono tracking-wide")}
      {...register(name as Exclude<Name, "authors" | "tags" | "categories" | "is_signed" | "is_first_edition" | "rating">)}
    />
  )
  return (
    <FieldShell name={name} label={label} htmlFor={id} hint={hint} required={required} className={className} errorId={`${id}-note`}>
      {suffix ? <div className="flex gap-2">{input}{suffix}</div> : input}
    </FieldShell>
  )
}

export function TextAreaField({ name, label, hint, rows = 4, className, placeholder }: { name: "summary" | "notes" | "review"; label: string; hint?: ReactNode; rows?: number; className?: string; placeholder?: string }) {
  const { register } = useFormContext<BookFormValues>()
  const id = useId()
  const error = useFieldError(name)
  return (
    <FieldShell name={name} label={label} htmlFor={id} hint={hint} className={className} errorId={`${id}-note`}>
      <textarea
        id={id}
        rows={rows}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-note` : undefined}
        className="min-h-24 w-full resize-y border border-input bg-paper-raised px-3 py-2 text-base shadow-[inset_0_1px_2px_rgb(var(--shadow-rgb)/0.07)] outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/80 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 aria-invalid:border-destructive md:text-sm dark:bg-sunken/60"
        {...register(name)}
      />
    </FieldShell>
  )
}

interface SelectFieldProps {
  name: "binding" | "rarity" | "condition" | "read_status"
  label: string
  options: readonly { value: string; label: string }[]
  /** Label of the empty choice; omit when the field always has a value. */
  empty?: string
  className?: string
}

export function SelectField({ name, label, options, empty, className }: SelectFieldProps) {
  const { control } = useFormContext<BookFormValues>()
  const id = useId()
  const error = useFieldError(name)
  const choices = empty === undefined ? options : [{ value: "", label: empty }, ...options]
  return (
    <FieldShell name={name} label={label} htmlFor={id} className={className} errorId={`${id}-note`}>
      <Controller
        control={control}
        name={name}
        render={({ field }) => <Select id={id} value={field.value ?? ""} options={choices} invalid={!!error} aria-describedby={error ? `${id}-note` : undefined} triggerRef={field.ref} onBlur={field.onBlur} onValueChange={field.onChange} />}
      />
    </FieldShell>
  )
}

export function SwitchField({ name, label, hint }: { name: "is_signed" | "is_first_edition"; label: string; hint?: string }) {
  const { control } = useFormContext<BookFormValues>()
  const id = useId()
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <div className="flex min-h-11 items-center justify-between gap-4 border border-border bg-paper-raised px-3 py-2">
          <div>
            <Label htmlFor={id} className="text-sm font-medium">
              {label}
            </Label>
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
          </div>
          <Switch id={id} checked={field.value} onCheckedChange={field.onChange} aria-label={label} />
        </div>
      )}
    />
  )
}

/** A titled group inside a section. */
export function FieldGroup({ title, description, children, columns = 2 }: { title?: string; description?: ReactNode; children: ReactNode; columns?: 1 | 2 | 3 }) {
  const cols = { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-3" }[columns]
  return (
    <div className="space-y-3">
      {title && <h4 className="eyebrow">{title}</h4>}
      {description && <p className="-mt-1.5 text-xs text-muted-foreground">{description}</p>}
      <div className={cn("grid gap-4", cols)}>{children}</div>
    </div>
  )
}
