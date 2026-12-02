"use client"

import { type FormEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import { PasswordField } from "./password-field"
import { MIN_PASSWORD } from "./password-rules"
import { useAuth } from "@/lib/api/hooks"

export interface SetupErrors {
  password?: string
  confirm?: string
}

export function validateSetup(password: string, confirm: string): SetupErrors {
  const errors: SetupErrors = {}
  if (password.length < MIN_PASSWORD) errors.password = `Use at least ${MIN_PASSWORD} characters.`
  if (confirm !== password) errors.confirm = "The two passwords do not match."
  return errors
}

const hasErrors = (errors: SetupErrors) => Object.keys(errors).length > 0

/** Form state + submit rules for login and first-run setup. */
function useCredentialForm(onSuccess?: () => void) {
  const { login, setup, setupRequired } = useAuth()
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  // Field errors only appear after a submit attempt, so typing is never scolded.
  const [attempted, setAttempted] = useState(false)
  const mutation = setupRequired ? setup : login
  const fieldErrors = setupRequired && attempted ? validateSetup(password, confirm) : {}

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setAttempted(true)
    if (setupRequired && hasErrors(validateSetup(password, confirm))) return
    mutation.mutate(password, { onSuccess: () => onSuccess?.() })
  }
  return { setupRequired, password, setPassword, confirm, setConfirm, fieldErrors, error: mutation.error?.message ?? null, pending: mutation.isPending, submit }
}

function submitLabel(pending: boolean, setupRequired: boolean): string {
  if (pending) return "One moment…"
  return setupRequired ? "Create password and sign in" : "Unlock"
}

/** What a first-time owner needs to know before choosing the password. */
function SetupNote() {
  return (
    <ul className="grid gap-1 border-l-2 border-brass pl-3 text-xs text-muted-foreground">
      <li>This is the only account. It protects adding, editing, importing and settings.</li>
      <li>Browsing stays open to anyone who can reach this site.</li>
      <li>You can change it later in Settings, under Security.</li>
    </ul>
  )
}

/** Login, or first-run password creation when the backend reports `setup_required`. */
export function LoginForm({ onSuccess }: { onSuccess?: () => void }) {
  const form = useCredentialForm(onSuccess)
  return (
    <form onSubmit={form.submit} className="grid gap-4" noValidate>
      {form.setupRequired && <SetupNote />}
      <PasswordField
        label={form.setupRequired ? "New admin password" : "Password"}
        autoComplete={form.setupRequired ? "new-password" : "current-password"}
        autoFocus
        value={form.password}
        onChange={form.setPassword}
        error={form.fieldErrors.password}
        showStrength={form.setupRequired}
      />
      {form.setupRequired && <PasswordField label="Confirm password" autoComplete="new-password" value={form.confirm} onChange={form.setConfirm} error={form.fieldErrors.confirm} />}
      {form.error && (
        <p role="alert" className="border-l-2 border-destructive bg-destructive/8 px-3 py-2 text-sm text-destructive">
          {form.error}
        </p>
      )}
      <Button type="submit" disabled={form.pending || form.password.length === 0}>
        {submitLabel(form.pending, form.setupRequired)}
      </Button>
    </form>
  )
}
