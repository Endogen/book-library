import { describe, expect, it } from "vitest"
import { bookCandidateSchema, type BookCandidate, type TextLookup } from "@/lib/api/schemas/lookup"
import { providerOutcomes, rankMatches, strengthOf } from "./matches"

const cand = (over: Partial<BookCandidate>): BookCandidate => bookCandidateSchema.parse({ title: "Piranesi", authors: ["Susanna Clarke"], provider: "openlibrary", confidence: 0.9, ...over })
const group = (provider: string, candidates: BookCandidate[], extra: Partial<TextLookup["results"][number]> = {}): TextLookup["results"][number] => ({ provider, ok: true, error: null, candidates, ...extra })

describe("rankMatches", () => {
  it("shows one book once, with every provider that knows it", () => {
    const matches = rankMatches([
      group("openlibrary", [cand({ barcode: "9781526613639", confidence: 0.7 })]),
      group("googlebooks", [cand({ barcode: "9781526613639", provider: "googlebooks", confidence: 0.95, cover_url: "https://x/c.jpg" })]),
    ])
    expect(matches).toHaveLength(1)
    expect(matches[0]).toMatchObject({ providers: ["openlibrary", "googlebooks"], confidence: 0.95 })
    expect(matches[0].candidate.cover_url).toBe("https://x/c.jpg")
  })

  it("joins barcode-less hits by title and author, ignoring case and punctuation", () => {
    const matches = rankMatches([group("a", [cand({ title: "Die Wand" })]), group("b", [cand({ title: "die  wand!", provider: "b" })])])
    expect(matches).toHaveLength(1)
  })

  it("ranks by confidence, then covers", () => {
    const matches = rankMatches([group("a", [cand({ title: "B", confidence: 0.6 }), cand({ title: "A", confidence: 0.9 }), cand({ title: "C", confidence: 0.6, cover_url: "https://c" })])])
    expect(matches.map((m) => m.candidate.title)).toEqual(["A", "C", "B"])
  })
})

describe("strengthOf / providerOutcomes", () => {
  it("buckets confidence", () => {
    expect([0.95, 0.8, 0.6, 0.4].map(strengthOf)).toEqual(["strong", "strong", "likely", "possible"])
  })
  it("reports failed and empty providers", () => {
    const out = providerOutcomes([group("a", []), group("b", [], { ok: false, error: "HTTP 401" }), group("c", [cand({})])])
    expect(out).toEqual({ failed: [{ provider: "b", error: "HTTP 401" }], empty: ["a"] })
  })
})
