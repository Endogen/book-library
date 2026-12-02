import type { Provider } from "@/lib/api/schemas"

/**
 * Credential form model generated from a provider's `config_schema`.
 * Secrets are WRITE-ONLY: the server only says whether one is stored (`has_secrets`), so a secret field is
 * always blank on load; blank means "keep what is stored", a typed value replaces it, and clearing is explicit.
 */
export interface FormField {
  field: string
  label: string
  secret: boolean
  required: boolean
  /** A secret is already stored server-side. */
  saved: boolean
  /** Stored value of a NON-secret field ("" for secrets: they never leave the server). */
  initial: string
}

export type FormValues = Record<string, string>
export type FieldErrors = Record<string, string>
export type Cleared = ReadonlySet<string>

export function buildFields(provider: Provider): FormField[] {
  return provider.config_schema.map((f) => ({
    field: f.field,
    label: f.label,
    secret: f.secret,
    required: f.required,
    saved: f.secret && provider.has_secrets[f.field] === true,
    initial: f.secret ? "" : (provider.config[f.field] ?? ""),
  }))
}

export function initialValues(fields: readonly FormField[]): FormValues {
  return Object.fromEntries(fields.map((f) => [f.field, f.initial]))
}

function hasValue(field: FormField, values: FormValues, cleared: Cleared): boolean {
  if ((values[field.field] ?? "").trim() !== "") return true
  return field.secret && field.saved && !cleared.has(field.field)
}

export function validate(fields: readonly FormField[], values: FormValues, cleared: Cleared): FieldErrors {
  const errors: FieldErrors = {}
  for (const field of fields) {
    if (field.required && !hasValue(field, values, cleared)) errors[field.field] = `${splitLabel(field.label).title} is required.`
  }
  return errors
}

/** The `config` object for `PUT /providers/{key}`: only changed fields; `null` clears; null result = nothing to save. */
export function buildUpdate(fields: readonly FormField[], values: FormValues, cleared: Cleared): Record<string, string | null> | null {
  const update: Record<string, string | null> = {}
  for (const field of fields) {
    const typed = (values[field.field] ?? "").trim()
    if (field.secret) {
      if (typed) update[field.field] = typed
      else if (cleared.has(field.field) && field.saved) update[field.field] = null
    } else if (typed !== field.initial) {
      update[field.field] = typed === "" ? null : typed
    }
  }
  return Object.keys(update).length > 0 ? update : null
}

export function isDirty(fields: readonly FormField[], values: FormValues, cleared: Cleared): boolean {
  return buildUpdate(fields, values, cleared) !== null
}

/** Backend labels carry hints in prose ("API key (optional, raises the quota)"); split them for display. */
export function splitLabel(label: string): { title: string; hint?: string } {
  const paren = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(label)
  let title = paren ? paren[1] : label
  const hints: string[] = []
  const comma = /^([^,]*),\s*(e\.g\..*)$/.exec(title)
  if (comma) {
    title = comma[1]
    hints.push(comma[2])
  }
  if (paren) hints.push(paren[2])
  return { title: title.trim(), hint: hints.length ? hints.join(" · ") : undefined }
}
