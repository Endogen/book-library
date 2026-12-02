/** Helpers around API tokens. The plaintext exists only in the creation response; nothing here persists it. */

const MAX_NAME = 80

/** `cdx_2k1J…jMOg`: enough to recognise, not enough to use. */
export function maskToken(token: string): string {
  if (token.length < 16) return "••••••••"
  return `${token.slice(0, 8)}…${token.slice(-4)}`
}

export type NameCheck = { ok: true; name: string } | { ok: false; error: string }

export function validateTokenName(raw: string): NameCheck {
  const name = raw.trim()
  if (!name) return { ok: false, error: "Give the token a name so you can recognise it later." }
  if (name.length > MAX_NAME) return { ok: false, error: `Keep the name under ${MAX_NAME} characters.` }
  return { ok: true, name }
}

const UNITS: readonly { unit: Intl.RelativeTimeFormatUnit; ms: number }[] = [
  { unit: "year", ms: 365 * 86_400_000 },
  { unit: "month", ms: 30 * 86_400_000 },
  { unit: "day", ms: 86_400_000 },
  { unit: "hour", ms: 3_600_000 },
  { unit: "minute", ms: 60_000 },
]

export function describeLastUsed(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "Never used"
  const elapsed = now.getTime() - new Date(iso).getTime()
  const unit = UNITS.find((u) => elapsed >= u.ms)
  if (!unit) return "Used just now"
  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "always" })
  return `Used ${formatter.format(-Math.floor(elapsed / unit.ms), unit.unit)}`
}
