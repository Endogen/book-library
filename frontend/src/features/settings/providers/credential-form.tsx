"use client"

import { CheckCircle2, KeyRound, PlugZap, XCircle } from "lucide-react"
import { useId, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { useTestProvider, useUpdateProvider } from "@/lib/api/hooks"
import type { Provider } from "@/lib/api/schemas"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import { buildFields, buildUpdate, initialValues, isDirty, splitLabel, validate, type FormField } from "./config-form"
import { providerMeta } from "./provider-meta"

function SecretNote({ field, cleared, onClear, onUndo }: { field: FormField; cleared: boolean; onClear: () => void; onUndo: () => void }) {
  if (!field.saved) return null
  return cleared ? (
    <p className="text-xs text-destructive">
      The saved value will be removed when you save.{" "}
      <button type="button" onClick={onUndo} className="font-medium underline underline-offset-4">
        Undo
      </button>
    </p>
  ) : (
    <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1 text-forest">
        <CheckCircle2 className="size-3.5" aria-hidden="true" /> Saved on the server
      </span>
      <span>It is never shown again. Type a new value to replace it.</span>
      <button type="button" onClick={onClear} className="font-medium text-destructive underline underline-offset-4">
        Remove
      </button>
    </p>
  )
}

interface FieldRowProps {
  field: FormField
  value: string
  error?: string
  cleared: boolean
  onChange: (value: string) => void
  onClear: () => void
  onUndo: () => void
}

function FieldLabel({ id, field, title }: { id: string; field: FormField; title: string }) {
  return (
    <Label htmlFor={id} className="flex-wrap gap-x-2 gap-y-0.5 leading-snug">
      <span>{title}</span>
      <span className={cn("text-xs font-normal", field.required ? "text-oxblood" : "text-muted-foreground")}>{field.required ? "Required" : "Optional"}</span>
      {field.secret && (
        <span className="inline-flex items-center gap-1 text-xs font-normal text-muted-foreground">
          <KeyRound className="size-3" aria-hidden="true" /> secret
        </span>
      )}
    </Label>
  )
}

function FieldMessage({ id, hint, error }: { id: string; hint?: string; error?: string }) {
  if (error) {
    return (
      <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
        {error}
      </p>
    )
  }
  return hint ? (
    <p id={`${id}-hint`} className="text-xs text-muted-foreground">
      {hint}
    </p>
  ) : null
}

function describedBy(id: string, hint?: string, error?: string): string | undefined {
  if (error) return `${id}-error`
  return hint ? `${id}-hint` : undefined
}

function FieldRow({ field, value, error, cleared, onChange, onClear, onUndo }: FieldRowProps) {
  const id = useId()
  const { title, hint } = splitLabel(field.label)
  const placeholder = field.saved && !cleared ? "••• saved" : ""
  const described = describedBy(id, hint, error)
  return (
    // content-start: when a neighbour's hint makes this grid cell taller, the rows stay packed at the top
    // instead of the spare height being shared between label and input (which misaligned the row).
    <div className="grid grid-cols-1 content-start gap-1.5">
      <FieldLabel id={id} field={field} title={title} />
      <Input
        id={id}
        type={field.secret ? "password" : "text"}
        value={value}
        placeholder={placeholder}
        autoComplete={field.secret ? "new-password" : "off"}
        spellCheck={false}
        aria-invalid={error ? true : undefined}
        aria-describedby={described}
        onChange={(e) => onChange(e.target.value)}
        className={cn(field.secret && "font-mono tracking-wide")}
      />
      <FieldMessage id={id} hint={hint} error={error} />
      {field.secret && <SecretNote field={field} cleared={cleared} onClear={onClear} onUndo={onUndo} />}
    </div>
  )
}

function TestResult({ ok, message }: { ok: boolean; message: string }) {
  const Icon = ok ? CheckCircle2 : XCircle
  return (
    <p
      role="status"
      className={cn("flex items-start gap-2 border-l-2 px-3 py-2 text-sm", ok ? "border-forest bg-forest/8 text-forest" : "border-destructive bg-destructive/8 text-destructive")}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{message}</span>
    </p>
  )
}

/** Form state, validation and the save call. Secrets are write-only: typed text is dropped after a save. */
function useCredentialState(provider: Provider, onSaved: () => void) {
  const fields = buildFields(provider)
  const [values, setValues] = useState(() => initialValues(fields))
  const [cleared, setCleared] = useState<ReadonlySet<string>>(new Set())
  const [showErrors, setShowErrors] = useState(false)
  const update = useUpdateProvider()
  const errors = showErrors ? validate(fields, values, cleared) : {}
  const dirty = isDirty(fields, values, cleared)
  const setValue = (field: string, value: string) => setValues((prev) => ({ ...prev, [field]: value }))
  const setClearedFlag = (field: string, on: boolean) =>
    setCleared((prev) => {
      const next = new Set(prev)
      if (on) next.add(field)
      else next.delete(field)
      return next
    })
  const save = (e: FormEvent) => {
    e.preventDefault()
    setShowErrors(true)
    if (Object.keys(validate(fields, values, cleared)).length > 0) return
    const config = buildUpdate(fields, values, cleared)
    if (!config) return
    update.mutate(
      { key: provider.key, update: { config } },
      {
        onSuccess: () => {
          toast.success(`${provider.name} credentials saved.`)
          onSaved()
          setValues((v) => Object.fromEntries(fields.map((f) => [f.field, f.secret ? "" : (v[f.field] ?? "").trim()])))
          setCleared(new Set())
          setShowErrors(false)
        },
        onError: (err) => toast.error(err.message),
      },
    )
  }
  return { fields, values, cleared, errors, dirty, saving: update.isPending, setValue, setClearedFlag, save }
}

function TestOutcome({ test }: { test: ReturnType<typeof useTestProvider> }) {
  if (test.data) return <TestResult ok={test.data.ok} message={test.data.message ?? (test.data.ok ? "Connection works." : "The provider did not answer.")} />
  if (test.error) return <TestResult ok={false} message={test.error.message} />
  return null
}

function testHint(dirty: boolean, configured: boolean): string | null {
  if (dirty) return "Save your changes to test them."
  return configured ? null : "Add the required fields to test."
}

/** Credential form generated from `config_schema`. Secrets are write-only: they are never prefilled or echoed. */
export function CredentialForm({ provider }: { provider: Provider }) {
  const test = useTestProvider()
  const state = useCredentialState(provider, () => test.reset())
  const { fields, dirty } = state
  const hint = testHint(dirty, provider.configured)
  return (
    <form onSubmit={state.save} className="grid grid-cols-1 gap-4" noValidate aria-label={`${provider.name} credentials`}>
      <div className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", fields.length === 0 && "hidden")}>
        {fields.map((field) => (
          <FieldRow
            key={field.field}
            field={field}
            value={state.values[field.field] ?? ""}
            error={state.errors[field.field]}
            cleared={state.cleared.has(field.field)}
            onChange={(v) => state.setValue(field.field, v)}
            onClear={() => state.setClearedFlag(field.field, true)}
            onUndo={() => state.setClearedFlag(field.field, false)}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {fields.length > 0 && (
          <Button type="submit" disabled={!dirty || state.saving}>
            {state.saving && <Spinner />} Save credentials
          </Button>
        )}
        <Button type="button" variant="outline" disabled={dirty || test.isPending || !provider.configured} onClick={() => test.mutate(provider.key)}>
          {test.isPending ? <Spinner /> : <PlugZap aria-hidden="true" />} Test connection
        </Button>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      <TestOutcome test={test} />
      <UnverifiedNote provider={provider} show={!test.data && !test.error} />
    </form>
  )
}

function UnverifiedNote({ provider, show }: { provider: Provider; show: boolean }) {
  if (!show || !providerMeta(provider).unverified) return null
  return (
    <p className="text-xs text-muted-foreground">
      This integration was built against the provider&apos;s documentation and recorded replies. Test connection is the real check with your account.
    </p>
  )
}
