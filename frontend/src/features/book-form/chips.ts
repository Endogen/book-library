/** Splits pasted/typed text into clean chip values (comma, semicolon or newline separated). */
export function splitChips(text: string): string[] {
  return text
    .split(/[,;\n]/)
    .map((t) => t.trim().replace(/\s+/g, " "))
    .filter(Boolean)
}

/** Appends values, skipping ones already present (case-insensitive) and keeping the existing casing. */
export function addChips(list: string[], text: string): string[] {
  const seen = new Set(list.map((v) => v.toLowerCase()))
  const next = [...list]
  for (const value of splitChips(text)) {
    if (!seen.has(value.toLowerCase())) {
      seen.add(value.toLowerCase())
      next.push(value)
    }
  }
  return next
}

export interface Suggestion {
  value: string
  /** True for the "create <typed text>" row. */
  create?: boolean
  count?: number
}

/** Suggestions for the typed text: prefix matches first, then substring matches, then a create row. */
export function suggest(options: { value: string; count?: number }[], chosen: string[], query: string, limit = 8): Suggestion[] {
  const q = query.trim().toLowerCase()
  const taken = new Set(chosen.map((c) => c.toLowerCase()))
  const pool = options.filter((o) => !taken.has(o.value.toLowerCase()))
  const starts = pool.filter((o) => o.value.toLowerCase().startsWith(q))
  const contains = q ? pool.filter((o) => !o.value.toLowerCase().startsWith(q) && o.value.toLowerCase().includes(q)) : []
  const list: Suggestion[] = [...starts, ...contains].slice(0, limit)
  const exact = [...pool, ...chosen.map((value) => ({ value }))].some((o) => o.value.toLowerCase() === q)
  if (q && !exact) list.push({ value: query.trim(), create: true })
  return list
}
