/**
 * ISBN / EAN helpers for the add flow. Mirrors the backend (`services/isbn.py`): the owner can type
 * hyphens or spaces, ISBN-10 and UPC-A are promoted to EAN-13, and the checksum decides validity.
 * Pure functions, no I/O.
 */

export type BarcodeIssue = "empty" | "chars" | "length" | "checksum"

export interface BarcodeCheck {
  /** Normalised EAN-13 (what the backend stores) when valid. */
  code: string | null
  /** Digits as typed without separators (upper-cased X). */
  cleaned: string
  valid: boolean
  issue: BarcodeIssue | null
  /** Short, human message for the first problem; null when valid. */
  message: string | null
  /** Set when the input was an ISBN-10. */
  isbn10: string | null
  /** True for 978/979 prefixed codes (real book ISBNs). */
  isBookland: boolean
}

const SEPARATORS = /[\s\-‐-―]/g

export function cleanBarcode(raw: string): string {
  return raw.replace(SEPARATORS, "").toUpperCase()
}

export function ean13CheckDigit(first12: string): number {
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 ? 3 : 1)
  return (10 - (sum % 10)) % 10
}

export function isbn10CheckDigit(first9: string): string {
  let sum = 0
  for (let i = 0; i < 9; i++) sum += Number(first9[i]) * (10 - i)
  const remainder = (11 - (sum % 11)) % 11
  return remainder === 10 ? "X" : String(remainder)
}

export const isValidEan13 = (value: string) => /^\d{13}$/.test(value) && ean13CheckDigit(value.slice(0, 12)) === Number(value[12])
export const isValidEan8 = (value: string) => {
  if (!/^\d{8}$/.test(value)) return false
  let sum = 0
  for (let i = 0; i < 7; i++) sum += Number(value[i]) * (i % 2 ? 1 : 3)
  return (10 - (sum % 10)) % 10 === Number(value[7])
}
export const isValidIsbn10 = (value: string) => /^\d{9}[\dX]$/.test(value) && isbn10CheckDigit(value.slice(0, 9)) === value[9]

export function isbn10ToIsbn13(isbn10: string): string {
  const body = `978${isbn10.slice(0, 9)}`
  return body + ean13CheckDigit(body)
}

export function isbn13ToIsbn10(isbn13: string): string | null {
  if (!isbn13.startsWith("978")) return null
  const body = isbn13.slice(3, 12)
  return body + isbn10CheckDigit(body)
}

/** "9780441172719" -> "978-0-441-17271-9"-ish grouping is locale data; we only group 3-1-... loosely for display. */
export function formatIsbn13(code: string): string {
  return /^\d{13}$/.test(code) ? `${code.slice(0, 3)}-${code.slice(3, 4)}-${code.slice(4, 9)}-${code.slice(9, 12)}-${code.slice(12)}` : code
}

function fail(cleaned: string, issue: BarcodeIssue, message: string): BarcodeCheck {
  return { code: null, cleaned, valid: false, issue, message, isbn10: null, isBookland: false }
}

function ok(code: string, cleaned: string, isbn10: string | null): BarcodeCheck {
  return { code, cleaned, valid: true, issue: null, message: null, isbn10, isBookland: /^97[89]/.test(code) }
}

function promote(cleaned: string): { value: string; isbn10: string | null } | null {
  if (/^\d{9}[\dX]$/.test(cleaned)) return isValidIsbn10(cleaned) ? { value: isbn10ToIsbn13(cleaned), isbn10: cleaned } : null
  if (/^\d{12}$/.test(cleaned)) return { value: `0${cleaned}`, isbn10: null }
  return { value: cleaned, isbn10: null }
}

/** Describes what is wrong with a partially typed code (used for live feedback). */
function diagnose(cleaned: string): BarcodeCheck {
  if (cleaned === "") return fail(cleaned, "empty", "Enter an ISBN or barcode.")
  if (!/^[\dX]+$/.test(cleaned) || /X.*\d|X{2,}/.test(cleaned)) return fail(cleaned, "chars", "Only digits (and a final X on ISBN-10) are allowed.")
  if (![10, 12, 13].includes(cleaned.length)) {
    const n = cleaned.length
    return fail(cleaned, "length", n < 10 ? `${n} of 10 or 13 digits` : `${n} digits: an ISBN has 10 or 13`)
  }
  return fail(cleaned, "checksum", "The check digit does not match. A digit may be mistyped.")
}

/** Validates and normalises what the owner typed or a scanner produced. */
export function checkBarcode(raw: string): BarcodeCheck {
  const cleaned = cleanBarcode(raw)
  const promoted = /^[\dX]+$/.test(cleaned) ? promote(cleaned) : null
  if (promoted && isValidEan13(promoted.value)) {
    return ok(promoted.value, cleaned, promoted.isbn10 ?? isbn13ToIsbn10(promoted.value))
  }
  return diagnose(cleaned)
}

/** Digits the keyboard-wedge/scanner path may feed: accept only plausible product codes. */
export function isScannableCode(value: string): boolean {
  return checkBarcode(value).valid || isValidEan8(value)
}
