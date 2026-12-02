"use client"

import { LogOut } from "lucide-react"
import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { authApi } from "@/lib/api/resources"
import { isApiError } from "@/lib/api/errors"
import { useAuth } from "@/lib/api/hooks"
import { qk } from "@/lib/api/keys"
import { FieldGroup } from "../ui"
import { PasswordField } from "@/features/auth/password-field"
import { validatePasswordChange, type PasswordChange, type PasswordErrors } from "@/features/auth/password-rules"

const EMPTY: PasswordChange = { current: "", next: "", confirm: "" }

function useChangePassword(onDone: () => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: PasswordChange) => authApi.changePassword(v.current, v.next),
    onSuccess: () => {
      toast.success("Password changed. Other devices have been signed out.")
      void qc.invalidateQueries({ queryKey: qk.auth })
      onDone()
    },
  })
}

function PasswordForm() {
  const [values, setValues] = useState<PasswordChange>(EMPTY)
  const [errors, setErrors] = useState<PasswordErrors>({})
  const change = useChangePassword(() => {
    setValues(EMPTY)
    setErrors({})
  })
  const set = (key: keyof PasswordChange) => (value: string) => setValues((v) => ({ ...v, [key]: value }))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const found = validatePasswordChange(values)
    setErrors(found)
    if (Object.keys(found).length === 0) change.mutate(values)
  }
  // The server's verdict on the current password belongs next to that field.
  const serverError = change.error?.message
  const currentError = errors.current ?? (isApiError(change.error) && change.error.code === "invalid_current_password" ? serverError : undefined)
  return (
    <form onSubmit={submit} noValidate className="grid max-w-md gap-4" aria-label="Change password">
      <PasswordField label="Current password" value={values.current} onChange={set("current")} error={currentError} autoComplete="current-password" />
      <PasswordField label="New password" value={values.next} onChange={set("next")} error={errors.next} autoComplete="new-password" showStrength />
      <PasswordField label="Repeat new password" value={values.confirm} onChange={set("confirm")} error={errors.confirm} autoComplete="new-password" />
      {change.error && !currentError && (
        <p role="alert" className="border-l-2 border-destructive bg-destructive/8 px-3 py-2 text-sm text-destructive">
          {serverError}
        </p>
      )}
      <div>
        <Button type="submit" disabled={change.isPending}>
          {change.isPending && <Spinner />} Change password
        </Button>
      </div>
    </form>
  )
}

export function SecurityPanel() {
  const { logout } = useAuth()
  return (
    <div className="grid grid-cols-1 gap-6">
      <FieldGroup title="Change password" description="One password protects every change to the library. Changing it signs out every other browser.">
        <PasswordForm />
      </FieldGroup>
      <FieldGroup title="Sessions" description="You stay signed in on this device for 30 days. API tokens are separate: changing the password does not revoke them (see API & MCP).">
        <div>
          <Button type="button" variant="outline" disabled={logout.isPending} onClick={() => logout.mutate()}>
            <LogOut aria-hidden="true" /> Sign out of this device
          </Button>
        </div>
      </FieldGroup>
    </div>
  )
}
