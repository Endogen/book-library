import type { BookCandidate, TextLookup } from "@/lib/api/schemas/lookup"

export interface Match {
  /** Stable identity: barcode when known, else normalised title and first author. */
  key: string
  candidate: BookCandidate
  /** Every provider that returned this book. */
  providers: string[]
  confidence: number
}

export type Strength = "strong" | "likely" | "possible"

export const strengthOf = (confidence: number): Strength => (confidence >= 0.8 ? "strong" : confidence >= 0.55 ? "likely" : "possible")

export const STRENGTH_LABEL: Record<Strength, string> = { strong: "Strong match", likely: "Likely", possible: "Possible" }

const normalise = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim()

export function matchKey(candidate: BookCandidate): string {
  if (candidate.barcode) return `code:${candidate.barcode}`
  return `text:${normalise(candidate.title)}|${normalise(candidate.authors[0] ?? "")}`
}

const richer = (a: BookCandidate, b: BookCandidate): BookCandidate => {
  const score = (c: BookCandidate) => (c.cover_url ? 2 : 0) + (c.summary ? 1 : 0) + (c.publisher ? 1 : 0) + (c.page_count ? 1 : 0)
  return score(b) > score(a) ? b : a
}

/** Merges the per-provider answers into one ranked list: same book from several providers shows once. */
export function rankMatches(results: TextLookup["results"]): Match[] {
  const byKey = new Map<string, Match>()
  for (const group of results) {
    for (const candidate of group.candidates) {
      const key = matchKey(candidate)
      const known = byKey.get(key)
      if (!known) {
        byKey.set(key, { key, candidate, providers: [group.provider], confidence: candidate.confidence })
        continue
      }
      if (!known.providers.includes(group.provider)) known.providers.push(group.provider)
      known.confidence = Math.max(known.confidence, candidate.confidence)
      known.candidate = richer(known.candidate, candidate)
    }
  }
  return [...byKey.values()].sort((a, b) => b.confidence - a.confidence || Number(!!b.candidate.cover_url) - Number(!!a.candidate.cover_url) || a.candidate.title.localeCompare(b.candidate.title))
}

/** Providers that failed or answered nothing, for the calm "also tried" line. */
export function providerOutcomes(results: TextLookup["results"]): { failed: { provider: string; error: string }[]; empty: string[] } {
  return {
    failed: results.filter((r) => !r.ok).map((r) => ({ provider: r.provider, error: r.error ?? "did not answer" })),
    empty: results.filter((r) => r.ok && r.candidates.length === 0).map((r) => r.provider),
  }
}
