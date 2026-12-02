/** The backend's minimum (ARCHITECTURE section 10). */
export const MIN_PASSWORD = 8

export interface PasswordChange {
  current: string
  next: string
  confirm: string
}
export type PasswordErrors = Partial<Record<keyof PasswordChange, string>>

export function validatePasswordChange({ current, next, confirm }: PasswordChange): PasswordErrors {
  const errors: PasswordErrors = {}
  if (!current) errors.current = "Enter your current password."
  if (next.length < MIN_PASSWORD) errors.next = `Use at least ${MIN_PASSWORD} characters.`
  else if (next === current) errors.next = "Choose a password different from the current one."
  if (confirm !== next) errors.confirm = "The two passwords do not match."
  return errors
}

/** 0 (empty) to 4. A hint for the owner, not a gate: length matters most. */
export function passwordStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0
  if (password.length < MIN_PASSWORD) return 1
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length
  const points = (password.length >= 12 ? 1 : 0) + (password.length >= 16 ? 1 : 0) + (classes >= 3 ? 1 : 0)
  return (2 + Math.min(2, points)) as 2 | 3 | 4
}
