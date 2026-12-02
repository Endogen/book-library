"use client"

import { useId, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useAuth } from "@/lib/api/hooks"

const MIN_PASSWORD = 8

function validateSetup(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`
  if (password !== confirm) return "The two passwords do not match."
  return null
}

/** Form state + submit rules for login and first-run setup. */
function useCredentialForm(onSuccess?: () => void) {
  const { login, setup, setupRequired } = useAuth()
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [localError, setLocalError] = useState<string | null>(null)
  const mutation = setupRequired ? setup : login

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const problem = setupRequired ? validateSetup(password, confirm) : null
    setLocalError(problem)
    if (!problem) mutation.mutate(password, { onSuccess: () => onSuccess?.() })
  }
  return {
    setupRequired,
    password,
    setPassword,
    confirm,
    setConfirm,
    error: localError ?? mutation.error?.message ?? null,
    pending: mutation.isPending,
    submit,
  }
}

function Field({ id, label, ...input }: { id: string; label: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="password" {...input} />
    </div>
  )
}

function ErrorNote({ id, message }: { id: string; message: string }) {
  return (
    <p id={id} role="alert" className="border-l-2 border-destructive bg-destructive/8 px-3 py-2 text-sm text-destructive">
      {message}
    </p>
  )
}

function submitLabel(pending: boolean, setupRequired: boolean): string {
  if (pending) return "One moment…"
  return setupRequired ? "Create password" : "Unlock"
}

/** Login, or first-run password creation when the backend reports `setup_required`. */
export function LoginForm({ onSuccess }: { onSuccess?: () => void }) {
  const form = useCredentialForm(onSuccess)
  const id = useId()
  return (
    <form onSubmit={form.submit} className="grid gap-4" noValidate>
      <Field
        id={`${id}-pw`}
        label={form.setupRequired ? "New admin password" : "Password"}
        autoComplete={form.setupRequired ? "new-password" : "current-password"}
        autoFocus
        value={form.password}
        onChange={(e) => form.setPassword(e.target.value)}
        aria-invalid={!!form.error}
        aria-describedby={form.error ? `${id}-err` : undefined}
      />
      {form.setupRequired && (
        <Field id={`${id}-confirm`} label="Confirm password" autoComplete="new-password" value={form.confirm} onChange={(e) => form.setConfirm(e.target.value)} />
      )}
      {form.error && <ErrorNote id={`${id}-err`} message={form.error} />}
      <Button type="submit" disabled={form.pending || form.password.length === 0}>
        {submitLabel(form.pending, form.setupRequired)}
      </Button>
    </form>
  )
}
