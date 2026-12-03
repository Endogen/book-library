/** Comparison of two analytics query results (mock vs real backend) for `engine-live-contract.test.ts`. */
type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

/** Timings and cache flags differ by nature; everything else in `meta` is part of the contract. */
const META_KEYS = ["row_count", "truncated", "limit", "time_grain", "date_range"] as const

function canonical(value: unknown): Json {
  if (typeof value === "number") return Math.round(value * 1e6) / 1e6
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, v]) => [k, canonical(v)]),
    )
  }
  return (value ?? null) as Json
}

export interface Normalised {
  [section: string]: Json
}

/** The comparable part of a query result, with numbers rounded and keys sorted. */
export function normalise(result: unknown): Normalised {
  const r = result as Record<string, Record<string, unknown>>
  const meta = Object.fromEntries(META_KEYS.map((k) => [k, r.meta?.[k] ?? null]))
  return canonical({ columns: r.columns, rows: r.rows, drill: r.drill, totals: r.totals, comparison: r.comparison ?? null, meta }) as Normalised
}

const show = (value: Json) => JSON.stringify(value)

function rowDiffs(mock: Json[], real: Json[], section: string): string[] {
  if (show(mock) === show(real)) return []
  const asSet = (rows: Json[]) => rows.map(show).sort().join("\n")
  const issues = [`${section}: ${mock.length} rows in the mock, ${real.length} in the backend${asSet(mock) === asSet(real) ? " (same rows, different order)" : ""}`]
  for (let i = 0; i < Math.max(mock.length, real.length) && issues.length < 4; i++) {
    if (show(mock[i] ?? null) !== show(real[i] ?? null)) issues.push(`  [${i}] mock ${show(mock[i] ?? null)} / backend ${show(real[i] ?? null)}`)
  }
  return issues
}

function comparisonDiffs(a: Record<string, Json> | null, b: Record<string, Json> | null): string[] {
  if (!a || !b) return show(a) === show(b) ? [] : [`comparison: mock ${a ? "present" : "absent"} / backend ${b ? "present" : "absent"}`]
  const issues = ["range", "totals", "delta"].filter((key) => show(a[key]) !== show(b[key])).map((key) => `comparison.${key}: mock ${show(a[key])} / backend ${show(b[key])}`)
  return [...issues, ...rowDiffs(a.rows as Json[], b.rows as Json[], "comparison.rows")]
}

/** Readable differences between the mock's result and the backend's (empty when they agree). */
export function diffResults(mock: Normalised, real: Normalised): string[] {
  const sections = ["columns", "totals", "meta"].filter((s) => show(mock[s]) !== show(real[s])).map((s) => `${s}: mock ${show(mock[s])} / backend ${show(real[s])}`)
  return [
    ...sections,
    ...rowDiffs(mock.rows as Json[], real.rows as Json[], "rows"),
    ...rowDiffs(mock.drill as Json[], real.drill as Json[], "drill"),
    ...comparisonDiffs(mock.comparison as Record<string, Json> | null, real.comparison as Record<string, Json> | null),
  ]
}
