"use client"

import { Eye, EyeOff } from "lucide-react"
import { useId, useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { passwordStrength } from "./password-rules"

const STRENGTH_LABEL = ["", "Too short", "Fair", "Good", "Strong"] as const

export function StrengthMeter({ password }: { password: string }) {
  const level = passwordStrength(password)
  return (
    <div className="grid gap-1" aria-live="polite">
      <div className="flex gap-1" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={cn("h-1 flex-1 bg-rule", i <= level && (level === 1 ? "bg-destructive" : level === 2 ? "bg-warning" : "bg-forest"))} />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{level === 0 ? "At least 8 characters. A passphrase of several words works well." : `Strength: ${STRENGTH_LABEL[level]}`}</p>
    </div>
  )
}

interface PasswordFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  autoComplete: "current-password" | "new-password" | "off"
  showStrength?: boolean
  autoFocus?: boolean
}

/** Password input with a reveal toggle, inline error and optional strength meter. */
export function PasswordField({ label, value, onChange, error, autoComplete, showStrength, autoFocus }: PasswordFieldProps) {
  const id = useId()
  const [shown, setShown] = useState(false)
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={shown ? "text" : "password"}
          value={value}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => onChange(e.target.value)}
          className="pr-11"
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          aria-pressed={shown}
          className="absolute top-0 right-0 grid size-9 place-items-center text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring touch:size-11"
        >
          {shown ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
        </button>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {showStrength && <StrengthMeter password={value} />}
    </div>
  )
}
