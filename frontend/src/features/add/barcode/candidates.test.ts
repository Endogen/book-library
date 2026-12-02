import { describe, expect, it } from "vitest"
import { bookCandidateSchema, type BookCandidate } from "@/lib/api/schemas/lookup"
import {
  availableFields,
  choiceReducer,
  comparisonKey,
  differingFields,
  fieldOptions,
  initialChoice,
  providerLabel,
  resolveChoice,
  toFormValues,
  wholesaleProvider,
  type ProviderCandidate,
} from "./candidates"

const cand = (provider: string, over: Partial<BookCandidate>): ProviderCandidate => ({
  provider,
  candidate: bookCandidateSchema.parse({ title: "Piranesi", provider, authors: ["Susanna Clarke"], ...over }),
})

const OL = cand("openlibrary", { publisher: "Bloomsbury Publishing", published_date: "2020", page_count: 272, summary: "Short", cover_url: "https://c/ol.jpg" })
const GB = cand("googlebooks", { publisher: "Bloomsbury", published_date: "2020-09-15", page_count: 272, summary: "A much longer summary", categories: ["Fiction"], cover_url: "https://c/gb.jpg" })
const DNB = cand("dnb", { authors: ["Clarke, Susanna"], publisher: "Bloomsbury Berlin", page_count: 336, language: "de" })
const ENTRIES = [OL, GB, DNB]

describe("field options", () => {
  it("groups providers that agree and ignores empty values", () => {
    expect(fieldOptions("page_count", ENTRIES)).toEqual([
      { value: 272, providers: ["openlibrary", "googlebooks"] },
      { value: 336, providers: ["dnb"] },
    ])
    expect(fieldOptions("subtitle", ENTRIES)).toEqual([])
  })
  it("treats 'Last, First' and 'First Last' as the same author", () => {
    expect(fieldOptions("authors", ENTRIES)).toHaveLength(1)
    expect(comparisonKey("authors", ["Clarke, Susanna"])).toBe(comparisonKey("authors", ["Susanna Clarke"]))
  })
  it("finds the fields where providers disagree", () => {
    expect(differingFields(ENTRIES)).toEqual(["publisher", "published_date", "page_count", "summary", "cover_url"])
    expect(availableFields(ENTRIES)).toContain("language")
    expect(availableFields(ENTRIES)).not.toContain("edition")
  })
})

describe("initialChoice", () => {
  it("prefers the default provider and fills gaps from the others", () => {
    const choice = initialChoice(ENTRIES, "openlibrary")
    expect(choice).toMatchObject({ title: "openlibrary", publisher: "openlibrary", page_count: "openlibrary", categories: "googlebooks", language: "dnb" })
  })
  it("follows the backend's merged field_sources when they are valid", () => {
    const merged = bookCandidateSchema.parse({ title: "Piranesi", provider: "openlibrary", field_sources: { summary: "googlebooks", publisher: "dnb", edition: "nobody" } })
    const choice = initialChoice(ENTRIES, "openlibrary", merged)
    expect(choice.summary).toBe("googlebooks")
    expect(choice.publisher).toBe("dnb")
    expect(choice.edition).toBeUndefined()
  })
})

describe("choiceReducer", () => {
  const start = initialChoice(ENTRIES, "openlibrary")
  it("cherry-picks one field", () => {
    const next = choiceReducer(start, { type: "pick", field: "page_count", provider: "dnb" })
    expect(next.page_count).toBe("dnb")
    expect(next.title).toBe("openlibrary")
  })
  it("takes everything one provider has, keeping the rest", () => {
    const next = choiceReducer(start, { type: "all", provider: "googlebooks", entries: ENTRIES })
    expect(next).toMatchObject({ publisher: "googlebooks", summary: "googlebooks", categories: "googlebooks", language: "dnb" })
    expect(wholesaleProvider(ENTRIES, next)).toBe("googlebooks")
    expect(wholesaleProvider(ENTRIES, choiceReducer(next, { type: "pick", field: "page_count", provider: "dnb" }))).toBeNull()
  })
  it("detects a wholesale choice and resets", () => {
    const onlyGb = choiceReducer({}, { type: "all", provider: "googlebooks", entries: ENTRIES })
    expect(wholesaleProvider(ENTRIES, onlyGb)).toBe("googlebooks")
    expect(choiceReducer(onlyGb, { type: "reset", choice: start })).toBe(start)
  })
})

describe("resolve", () => {
  it("builds the chosen values and form values", () => {
    const choice = { ...initialChoice(ENTRIES, "openlibrary"), page_count: "dnb" }
    const resolved = resolveChoice(ENTRIES, choice)
    expect(resolved).toMatchObject({ title: "Piranesi", page_count: 336, publisher: "Bloomsbury Publishing", language: "de" })
    expect(toFormValues(resolved, "9781526613639")).toMatchObject({
      title: "Piranesi",
      authors: ["Susanna Clarke"],
      page_count: "336",
      language: "de",
      barcode: "9781526613639",
      categories: ["Fiction"],
    })
  })
  it("labels providers", () => {
    expect(providerLabel("googlebooks", { googlebooks: "Google Books" })).toBe("Google Books")
    expect(providerLabel("open_library")).toBe("Open Library")
  })
})
