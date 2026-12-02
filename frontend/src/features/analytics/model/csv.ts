import type { AnalyticsQueryResult } from "@/lib/api/schemas/analytics"

const needsQuotes = /[",\r\n]/

function cell(value: unknown): string {
  if (value === null || value === undefined) return ""
  const text = typeof value === "object" ? JSON.stringify(value) : String(value)
  // Spreadsheet formula injection: values starting with = + - @ are prefixed so Excel treats them as text.
  const safe = typeof value === "string" && /^[=+@]/.test(text) ? `'${text}` : text
  return needsQuotes.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** RFC 4180 CSV of a result: header = column labels, cells = raw engine values (not display-formatted). */
export function toCsv(result: AnalyticsQueryResult): string {
  const header = result.columns.map((c) => cell(c.label || c.key)).join(",")
  const lines = result.rows.map((row) => result.columns.map((c) => cell(row[c.key])).join(","))
  return [header, ...lines].join("\r\n")
}

/** Browser download of a text blob (CSV, JSON, SVG). */
export function downloadBlob(filename: string, content: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
