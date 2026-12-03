/** Number, delta and label formatting for analytics (pure; one place so every chart agrees). */
import type { Delta, Measure } from "@/lib/api/schemas/analytics"

/** What makes numbers and dates the owner's: the currency symbol and the locale conventions (`useFormatOptions`). */
export interface Localization {
  currency?: string
  locale?: string
}

export interface FormatOptions extends Localization {
  /** Short form for axes and tight marks: 1.5K. */
  compact?: boolean
}

const DASH = "—"
const MINUS = "−"
const DEFAULT_LOCALE = "en"

const numberFormats = new Map<string, Intl.NumberFormat>()
const dateFormats = new Map<string, Intl.DateTimeFormat>()

/** A cached formatter; a locale the engine rejects (the setting is free text) falls back to English. */
function cached<T>(cache: Map<string, T>, locale: string, options: object, make: (locale: string, options: object) => T): T {
  const key = `${locale}|${JSON.stringify(options)}`
  const hit = cache.get(key)
  if (hit) return hit
  let made: T
  try {
    made = make(locale, options)
  } catch {
    made = make(DEFAULT_LOCALE, options)
  }
  cache.set(key, made)
  return made
}

const numberFormat = (locale: string, options: Intl.NumberFormatOptions) => cached(numberFormats, locale, options, (l, o) => new Intl.NumberFormat(l, o))
const dateFormat = (locale: string, options: Intl.DateTimeFormatOptions) => cached(dateFormats, locale, options, (l, o) => new Intl.DateTimeFormat(l, o))

function compactNumber(value: number, locale: string): string {
  return numberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(value)
}

function plainNumber(value: number, locale: string, digits: number): string {
  return numberFormat(locale, { maximumFractionDigits: digits }).format(value)
}

const percent = (value: number, locale: string) => `${plainNumber(value, locale, 1)}%`

/** A share of a whole in percent points (33.3 is 33.3%) with a fixed number of decimals, in the locale's number style. */
export function formatShare(value: number, locale = DEFAULT_LOCALE, digits = 1): string {
  return `${numberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value)}%`
}

function money(value: number, opts: FormatOptions): string {
  const locale = opts.locale ?? DEFAULT_LOCALE
  if (opts.compact && Math.abs(value) >= 1000) return `${compactNumber(value, locale)}`
  // Whole units from 1000 up; below that the currency's own minor units (two for EUR, none for JPY).
  const whole = Math.abs(value) >= 1000 ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}
  try {
    return numberFormat(locale, { style: "currency", currency: opts.currency ?? "EUR", ...whole }).format(value)
  } catch {
    return `${value.toFixed(2)} ${opts.currency ?? ""}`.trim()
  }
}

type Formatter = (value: number, opts: FormatOptions, locale: string) => string

const big = (value: number, opts: FormatOptions) => opts.compact === true && Math.abs(value) >= 1000

const FORMATTERS: Record<string, Formatter> = {
  currency: (v, o) => money(v, o),
  percent: (v, _o, l) => percent(v, l),
  rating: (v, _o, l) => plainNumber(v, l, 1),
  days: (v, _o, l) => `${plainNumber(v, l, 1)} d`,
  integer: (v, o, l) => (big(v, o) ? compactNumber(v, l) : plainNumber(v, l, 0)),
}

const fallbackFormat: Formatter = (v, o, l) => (big(v, o) ? compactNumber(v, l) : plainNumber(v, l, 2))

/** Formats a measure value by its catalog `format` (integer, rating, currency, percent, days, ...). */
export function formatValue(value: unknown, format: string | null | undefined, opts: FormatOptions = {}): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return DASH
  const format_ = FORMATTERS[format ?? "integer"] ?? fallbackFormat
  return format_(value, opts, opts.locale ?? DEFAULT_LOCALE)
}

/* -------------------------------------------------------------------- deltas */

export interface DeltaView {
  text: string
  direction: "up" | "down" | "flat"
  /** good = favourable for the measure's polarity (forest), bad = unfavourable (oxblood). */
  tone: "good" | "bad" | "neutral"
}

function signed(value: number, suffix: string, digits: number, locale: string): string {
  const body = `${plainNumber(Math.abs(value), locale, digits)}${suffix}`
  if (value === 0) return body
  return `${value > 0 ? "+" : MINUS}${body}`
}

function toneOf(direction: DeltaView["direction"], polarity: Measure["polarity"]): DeltaView["tone"] {
  if (direction === "flat" || polarity === "neutral") return "neutral"
  return (direction === "up") === (polarity === "up") ? "good" : "bad"
}

/** Arrow direction, text and colour semantics of a change versus the previous period. */
export function deltaView(delta: Delta | null | undefined, polarity: Measure["polarity"], locale = DEFAULT_LOCALE): DeltaView | null {
  if (!delta) return null
  const basis = delta.pct ?? delta.abs
  if (basis === null) return null
  const direction = basis === 0 ? "flat" : basis > 0 ? "up" : "down"
  const text = delta.pct !== null ? signed(delta.pct, "%", 1, locale) : signed(basis, "", 2, locale)
  return { text, direction, tone: toneOf(direction, polarity) }
}

/* -------------------------------------------------------------------- labels */

export function humanize(key: string): string {
  const spaced = key.replace(/_/g, " ")
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export interface LabelColumn {
  key?: string
  grain?: string | null
  short?: boolean
  /** Locale of dates and month names (the owner's setting). */
  locale?: string
  /** Dimension with a fixed enum vocabulary (rarity, condition ...): snake_case values are humanized. */
  enumLike?: boolean
}

const parts = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number)
  return { y, m: m - 1, d }
}

/** A calendar date is not an instant: it is read and printed in UTC so no time zone can move it to another day. */
export function formatUtcDate(ms: number, locale: string | undefined, options: Intl.DateTimeFormatOptions): string {
  return dateFormat(locale ?? DEFAULT_LOCALE, { ...options, timeZone: "UTC" }).format(ms)
}

function dateText(iso: string, locale: string, options: Intl.DateTimeFormatOptions): string {
  const { y, m, d } = parts(iso)
  return formatUtcDate(Date.UTC(y, m, d), locale, options)
}

const month = (iso: string, locale: string) => dateText(iso, locale, { month: "short" })

function periodLabel(iso: string, grain: string, short: boolean, locale: string): string {
  const { y, m } = parts(iso)
  const yy = short ? `’${String(y).slice(2)}` : String(y)
  switch (grain) {
    case "year":
      return String(y)
    case "quarter":
      return `Q${Math.floor(m / 3) + 1} ${yy}`
    case "month":
      return `${month(iso, locale)} ${yy}`
    case "week":
      return short ? dayText(iso, locale, true) : `Week of ${dayText(iso, locale, false)}`
    default:
      return dayText(iso, locale, short)
  }
}

function dayText(iso: string, locale: string, short: boolean): string {
  return dateText(iso, locale, short ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" })
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
let languageNames: Intl.DisplayNames | null | undefined

function languageName(code: string): string {
  if (languageNames === undefined) {
    try {
      languageNames = new Intl.DisplayNames(["en"], { type: "language" })
    } catch {
      languageNames = null
    }
  }
  try {
    return languageNames?.of(code) ?? code
  } catch {
    return code
  }
}

function isEnumValue(col: LabelColumn, text: string): boolean {
  return col.enumLike === true && /^[a-z]+(_[a-z]+)*$/.test(text)
}

function textLabel(text: string, col: LabelColumn): string {
  if (col.grain && ISO_DAY.test(text)) return periodLabel(text, col.grain, col.short ?? false, col.locale ?? DEFAULT_LOCALE)
  if (col.key === "language") return languageName(text)
  return isEnumValue(col, text) ? humanize(text) : text
}

/** Display text of a dimension value (period labels by grain, languages by name, enums humanized). */
export function formatDimensionLabel(value: unknown, col: LabelColumn): string {
  if (value === null || value === undefined || value === "") return "Unknown"
  if (typeof value === "boolean") return value ? "Yes" : "No"
  return textLabel(String(value), col)
}
