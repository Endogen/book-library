/** "1 book", "3 books". */
export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`
}

export function formatCurrency(value: number | null, currency: string | null, locale = "en"): string {
  if (value === null) return "—"
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency: currency ?? "EUR" }).format(value)
  } catch {
    return `${value.toFixed(2)} ${currency ?? ""}`.trim()
  }
}

const shown = (value: number) => value.toFixed(value < 10 ? 1 : 0)

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ["KB", "MB", "GB"]
  let value = bytes / 1024
  let i = 0
  // Compare what is displayed, not the raw value: 1 048 575 bytes must read "1.0 MB", not "1024 KB".
  while (Number(shown(value)) >= 1024 && i < units.length - 1) {
    value /= 1024
    i++
  }
  return `${shown(value)} ${units[i]}`
}
