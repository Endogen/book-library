import { columnByKey } from "@/lib/book-columns"
import { plainValue, type ListRow } from "./columns"

const NUMBER = /^-?\d+(\.\d+)?$/
const FORMULA_START = /^[=+\-@\t\r]/

/** One RFC 4180 field. Text that a spreadsheet would run as a formula gets a leading apostrophe. */
export function csvCell(value: string): string {
  const safe = FORMULA_START.test(value) && !NUMBER.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** The visible columns as CSV: a header of column labels, then one line per row, in display order. */
export function toCsv(keys: readonly string[], rows: readonly ListRow[], locale = "en"): string {
  const columns = keys.filter((k) => k !== "cover")
  const header = columns.map((k) => csvCell(columnByKey(k)?.label ?? k))
  const lines = rows.map((row) => columns.map((k) => csvCell(plainValue(k, row, locale))).join(","))
  return [header.join(","), ...lines].join("\r\n")
}

/** Hands the CSV to the browser as a file download (with a BOM so Excel reads UTF-8). */
export function downloadCsv(filename: string, csv: string): void {
  const url = URL.createObjectURL(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }))
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
