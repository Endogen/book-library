import type { Book } from "@/lib/api/schemas/book"

/**
 * Physical sizes. The API stores millimetres; people think in centimetres or inches. This is the one place that converts
 * and formats: forms, the detail page, the list column and the scan wizard all go through it.
 */
export type LengthUnit = "cm" | "in"
export const LENGTH_UNITS: readonly LengthUnit[] = ["cm", "in"]

const MM_PER: Record<LengthUnit, number> = { cm: 10, in: 25.4 }
/** What the editor accepts (the API allows anything above 0, up to 1000 mm). */
export const MIN_MM = 1
export const MAX_MM = 1000
const SHOWN_DECIMALS: Record<LengthUnit, number> = { cm: 1, in: 2 }
const INPUT_DECIMALS = 2

type Dimensions = NonNullable<Book["dimensions"]>

const round = (value: number, decimals: number): number => Number(value.toFixed(decimals))
const roundMm = (mm: number): number => round(mm, 1)

/** `24.0` / `9.50`: fixed decimals, for reading. */
export function formatLength(mm: number, unit: LengthUnit): string {
  return (mm / MM_PER[unit]).toFixed(SHOWN_DECIMALS[unit])
}

/** `24` / `9.5`: what an input shows (trailing zeros dropped, at most two decimals). */
export function lengthText(mm: number, unit: LengthUnit): string {
  return String(round(mm / MM_PER[unit], INPUT_DECIMALS))
}

/** "24.0 × 16.0 × 3.2 cm"; unknown parts are "?"; "—" when nothing is known. */
export function formatDimensions(dims: Dimensions | null | undefined, unit: LengthUnit): string {
  const parts = dims ? [dims.height_mm, dims.width_mm, dims.thickness_mm] : []
  if (parts.every((part) => part === null || part === undefined)) return "—"
  return `${parts.map((mm) => (mm == null ? "?" : formatLength(mm, unit))).join(" × ")} ${unit}`
}

/** A typed number in `unit` as millimetres rounded to 0.1 (so switching units never drifts); null for blank or unreadable text. */
export function parseLengthMm(text: string, unit: LengthUnit): number | null {
  const cleaned = text.trim().replace(",", ".")
  if (cleaned === "" || !/^-?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null
  return roundMm(Number(cleaned) * MM_PER[unit])
}

const bound = (mm: number, unit: LengthUnit): string => String(round(mm / MM_PER[unit], INPUT_DECIMALS))

/** A message for text that is not a usable length in `unit`, null when it is blank or fine. */
export function lengthProblem(text: string, unit: LengthUnit): string | null {
  if (text.trim() === "") return null
  const mm = parseLengthMm(text, unit)
  if (mm === null) return "Enter a number, like 24.5"
  if (mm < MIN_MM || mm > MAX_MM) return `Between ${bound(MIN_MM, unit)} and ${bound(MAX_MM, unit)} ${unit}`
  return null
}

/** Inches in the US, centimetres elsewhere: only a starting point, the owner's choice is remembered. */
export function defaultLengthUnit(locale: string | undefined): LengthUnit {
  return locale === "en-US" ? "in" : "cm"
}
