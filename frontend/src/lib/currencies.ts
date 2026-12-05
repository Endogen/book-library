import type { SelectOption } from "@/components/ui/select"

/** The currencies offered in pickers (any ISO 4217 code the owner already uses stays selectable). */
export const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "JPY", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN", "CZK"] as const

/** Keeps a saved value selectable even when it is not in the short list. */
export function withCurrent<T extends string>(options: readonly T[], current: string): string[] {
  return options.includes(current as T) || !current ? [...options] : [current, ...options]
}

export const currencyOptions = (current: string): SelectOption[] => withCurrent(CURRENCIES, current).map((value) => ({ value, label: value }))
