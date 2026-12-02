/** Number, delta and label formatting for analytics (pure; one place so every chart agrees). */
import type { Delta, Measure } from "@/lib/api/schemas/analytics"

export interface FormatOptions {
  currency?: string
  locale?: string
  /** Short form for axes and tight marks: 1.5K. */
  compact?: boolean
}

const DASH = "—"
const MINUS = "−"

function compactNumber(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(value)
}

function plainNumber(value: number, locale: string, digits: number): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value)
}

function money(value: number, opts: FormatOptions): string {
  const locale = opts.locale ?? "en"
  if (opts.compact && Math.abs(value) >= 1000) return `${compactNumber(value, locale)}`
  const whole = Math.abs(value) >= 1000
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: opts.currency ?? "EUR",
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : 2,
    }).format(value)
  } catch {
    return `${value.toFixed(2)} ${opts.currency ?? ""}`.trim()
  }
}

type Formatter = (value: number, opts: FormatOptions, locale: string) => string

const big = (value: number, opts: FormatOptions) => opts.compact === true && Math.abs(value) >= 1000

const FORMATTERS: Record<string, Formatter> = {
  currency: (v, o) => money(v, o),
  percent: (v, _o, l) => `${plainNumber(v, l, 1)}%`,
  rating: (v, _o, l) => plainNumber(v, l, 1),
  days: (v, _o, l) => `${plainNumber(v, l, 1)} d`,
  integer: (v, o, l) => (big(v, o) ? compactNumber(v, l) : plainNumber(v, l, 0)),
}

const fallbackFormat: Formatter = (v, o, l) => (big(v, o) ? compactNumber(v, l) : plainNumber(v, l, 2))

/** Formats a measure value by its catalog `format` (integer, rating, currency, percent, days, ...). */
export function formatValue(value: unknown, format: string | null | undefined, opts: FormatOptions = {}): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return DASH
  const format_ = FORMATTERS[format ?? "integer"] ?? fallbackFormat
  return format_(value, opts, opts.locale ?? "en")
}

/** Formatter bound to a measure (or a result column). */
export const measureFormatter = (m: Pick<Measure, "format"> | { format?: string | null }, opts: FormatOptions = {}) => (v: unknown) => formatValue(v, m.format, opts)

/* -------------------------------------------------------------------- deltas */

export interface DeltaView {
  text: string
  direction: "up" | "down" | "flat"
  /** good = favourable for the measure's polarity (forest), bad = unfavourable (oxblood). */
  tone: "good" | "bad" | "neutral"
}

function signed(value: number, suffix: string, digits: number): string {
  const body = `${new Intl.NumberFormat("en", { maximumFractionDigits: digits }).format(Math.abs(value))}${suffix}`
  if (value === 0) return body
  return `${value > 0 ? "+" : MINUS}${body}`
}

function toneOf(direction: DeltaView["direction"], polarity: Measure["polarity"]): DeltaView["tone"] {
  if (direction === "flat" || polarity === "neutral") return "neutral"
  return (direction === "up") === (polarity === "up") ? "good" : "bad"
}

/** Arrow direction, text and colour semantics of a change versus the previous period. */
export function deltaView(delta: Delta | null | undefined, polarity: Measure["polarity"]): DeltaView | null {
  if (!delta) return null
  const basis = delta.pct ?? delta.abs
  if (basis === null) return null
  const direction = basis === 0 ? "flat" : basis > 0 ? "up" : "down"
  const text = delta.pct !== null ? signed(delta.pct, "%", 1) : signed(basis, "", 2)
  return { text, direction, tone: toneOf(direction, polarity) }
}

/* -------------------------------------------------------------------- labels */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

export function humanize(key: string): string {
  const spaced = key.replace(/_/g, " ")
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export interface LabelColumn {
  key?: string
  grain?: string | null
  short?: boolean
  /** Dimension with a fixed enum vocabulary (rarity, condition ...): snake_case values are humanized. */
  enumLike?: boolean
}

const parts = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number)
  return { y, m: m - 1, d }
}

function periodLabel(iso: string, grain: string, short: boolean): string {
  const { y, m, d } = parts(iso)
  const yy = short ? `’${String(y).slice(2)}` : String(y)
  switch (grain) {
    case "year":
      return String(y)
    case "quarter":
      return `Q${Math.floor(m / 3) + 1} ${yy}`
    case "month":
      return `${MONTHS[m]} ${yy}`
    case "week":
      return short ? `${d} ${MONTHS[m]}` : `Week of ${d} ${MONTHS[m]} ${y}`
    default:
      return short ? `${d} ${MONTHS[m]}` : `${d} ${MONTHS[m]} ${y}`
  }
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
  if (col.grain && ISO_DAY.test(text)) return periodLabel(text, col.grain, col.short ?? false)
  if (col.key === "language") return languageName(text)
  return isEnumValue(col, text) ? humanize(text) : text
}

/** Display text of a dimension value (period labels by grain, languages by name, enums humanized). */
export function formatDimensionLabel(value: unknown, col: LabelColumn): string {
  if (value === null || value === undefined || value === "") return "Unknown"
  if (typeof value === "boolean") return value ? "Yes" : "No"
  return textLabel(String(value), col)
}
