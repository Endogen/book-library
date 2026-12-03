import { describe, expect, it } from "vitest"
import { MOCK_CODES } from "./lookup"
import { createMockApi } from "./mock-api"
import { barcodeLookupSchema, textLookupSchema } from "../src/lib/api/schemas"
import { zBookCandidateOutput } from "../src/lib/api/generated/zod.gen"

const api = createMockApi()
const call = (pathname: string, search = "", session = { authed: true }, method = "GET", body: unknown = null) =>
  api.handle({ method, pathname: `/api/v1${pathname}`, search: new URLSearchParams(search), body, session })

describe("mock lookup", () => {
  it("default lookup stops at the first hit, all asks everyone, one failing and one slow", () => {
    const single = call(`/lookup/barcode/${MOCK_CODES.everywhere}`)
    const one = barcodeLookupSchema.parse(single.json)
    expect(one.results.map((r) => r.provider)).toEqual(["openlibrary"])
    const all = call(`/lookup/barcode/${MOCK_CODES.everywhere}`, "provider=all")
    const res = barcodeLookupSchema.parse(all.json)
    expect(res.results.map((r) => [r.provider, r.ok, !!r.candidate])).toEqual([
      ["openlibrary", true, true],
      ["googlebooks", true, true],
      ["dnb", true, true],
      ["hardcover", false, false],
    ])
    expect(all.delayMs).toBeGreaterThan(0)
  })
  it("falls back when the default misses or fails", () => {
    const miss = barcodeLookupSchema.parse(call(`/lookup/barcode/${MOCK_CODES.fallback}`).json)
    expect(miss.results.map((r) => r.provider)).toEqual(["openlibrary", "googlebooks"])
    const broken = barcodeLookupSchema.parse(call(`/lookup/barcode/${MOCK_CODES.defaultFails}`).json)
    expect(broken.results[0]).toMatchObject({ provider: "openlibrary", ok: false })
    expect(broken.results[1].candidate?.title).toBe("The Dispossessed")
  })
  it("flags a duplicate and rejects a bad checksum", () => {
    expect(barcodeLookupSchema.parse(call(`/lookup/barcode/${MOCK_CODES.duplicate}`).json).duplicate_book_id).not.toBeNull()
    expect(call("/lookup/barcode/9780441478126").status).toBe(422)
  })
  it("ranks text candidates", () => {
    const res = textLookupSchema.parse(call("/lookup/text", "title=piranesi&author=susanna clarke").json)
    expect(res.results.find((r) => r.provider === "openlibrary")?.candidates[0].title).toBe("Piranesi")
  })
  it("serves candidates with exactly the fields the backend's BookCandidate has (providers never send edition, series or live_*)", () => {
    const wire: Record<string, unknown>[] = []
    for (const code of Object.values(MOCK_CODES)) {
      const all = call(`/lookup/barcode/${code}`, "provider=all").json as { results: { candidate: Record<string, unknown> | null }[]; merged: Record<string, unknown> | null }
      wire.push(...all.results.flatMap((r) => (r.candidate ? [r.candidate] : [])), ...(all.merged ? [all.merged] : []))
    }
    const text = call("/lookup/text", "title=piranesi&author=clarke&provider=all").json as { results: { candidates: Record<string, unknown>[] }[] }
    wire.push(...text.results.flatMap((r) => r.candidates))
    expect(wire.length).toBeGreaterThan(8)
    const backendKeys = Object.keys(zBookCandidateOutput.shape).sort()
    for (const candidate of wire) expect(Object.keys(candidate).sort()).toEqual(backendKeys)
  })
  it("imports a candidate (409 when owned) and validates barcodes on create", () => {
    const candidate = barcodeLookupSchema.parse(call(`/lookup/barcode/${MOCK_CODES.everywhere}`).json).results[0].candidate
    expect(call("/lookup/candidate/import", "", { authed: false }, "POST", { candidate }).status).toBe(401)
    expect(call("/lookup/candidate/import", "", { authed: true }, "POST", { candidate }).status).toBe(201)
    expect(call("/lookup/candidate/import", "", { authed: true }, "POST", { candidate }).status).toBe(409)
    const bad = call("/books", "", { authed: true }, "POST", { title: "X", barcode: "123" })
    expect(bad.status).toBe(422)
  })
})
