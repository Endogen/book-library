/**
 * Mock of the lookup surface of the contract (ARCHITECTURE.md section 5): provider list, barcode and
 * text lookup across several providers, candidate import, image upload and cover endpoints.
 *
 * The data is arranged so the add wizard can be exercised end to end:
 *   - the same book comes back slightly different from every provider (pages, publisher, date, summary, cover),
 *   - one provider fails, one is slow (`delayMs`, honoured by the mock server and Playwright's route),
 *   - one answers "no match",
 *   - codes exist where the default provider misses, fails, or where nobody knows the book,
 *   - one code is already in the collection (duplicate warning).
 * Codes (EAN-13): see `MOCK_CODES`.
 */
import { coverSvg } from "./covers.ts"
import { ean13CheckDigit, isValidEan13 } from "../src/lib/isbn.ts"
import type { MockRequest, MockResponse } from "./mock-api.ts"

type Json = (data: unknown, status?: number, headers?: Record<string, string>) => MockResponse
type Fail = (status: number, code: string, message: string, details?: unknown) => MockResponse

const code13 = (body12: string) => body12 + ean13CheckDigit(body12)

/** Codes the e2e suite and a developer can scan or type. */
export const MOCK_CODES = {
  /** All providers know it, with differing data; hardcover fails, dnb is slow, isbndb-style "miss" is `lcc`. */
  everywhere: code13("978152661363"),
  /** Open Library has no record; Google Books and DNB do (the default falls back). */
  fallback: code13("978382570144"),
  /** The default provider fails; the next one answers. */
  defaultFails: code13("978055338016"),
  /** Nobody knows it. */
  unknown: code13("978099999999"),
  /** Nobody answered: two providers failed (timeout, quota) and the others have no record. */
  unreachable: code13("978031607409"),
  /** Already in the fixture collection (Left Hand of Darkness). */
  duplicate: "9780441478125",
  /** Batch scan extras. */
  batchA: code13("978006112008"),
  batchB: code13("978014028329"),
} as const

export interface MockProvider {
  key: string
  name: string
  enabled: boolean
  is_default: boolean
  priority: number
  configured: boolean
  capabilities: string[]
  config_schema: { field: string; label: string; secret: boolean; required: boolean }[]
  has_secrets: Record<string, boolean>
  config?: Record<string, string>
}

const apiKey = (required: boolean) => [{ field: "api_key", label: "API key", secret: true, required }]

export const lookupProviders = (): MockProvider[] => [
  { key: "openlibrary", name: "Open Library", enabled: true, is_default: true, priority: 1, configured: true, capabilities: ["metadata", "cover", "search_by_text"], config_schema: [], has_secrets: {}, config: {} },
  { key: "googlebooks", name: "Google Books", enabled: true, is_default: false, priority: 2, configured: true, capabilities: ["metadata", "cover", "price", "search_by_text"], config_schema: apiKey(false), has_secrets: { api_key: false }, config: {} },
  { key: "dnb", name: "Deutsche Nationalbibliothek", enabled: true, is_default: false, priority: 3, configured: true, capabilities: ["metadata", "search_by_text"], config_schema: [], has_secrets: {}, config: {} },
  { key: "hardcover", name: "Hardcover", enabled: true, is_default: false, priority: 4, configured: true, capabilities: ["metadata", "cover", "search_by_text"], config_schema: apiKey(true), has_secrets: { api_key: true }, config: {} },
  { key: "isbndb", name: "ISBNdb", enabled: false, is_default: false, priority: 5, configured: false, capabilities: ["metadata", "price"], config_schema: apiKey(true), has_secrets: { api_key: false }, config: {} },
]

interface Variant {
  title: string
  subtitle?: string | null
  authors: string[]
  publisher?: string | null
  published_date?: string | null
  page_count?: number | null
  summary?: string | null
  language?: string | null
  categories?: string[]
  binding?: string | null
  cover?: string | null
  confidence?: number
}

type Outcome = { kind: "hit"; variant: Variant } | { kind: "miss" } | { kind: "fail"; message: string }

const hit = (variant: Variant): Outcome => ({ kind: "hit", variant })
const MISS: Outcome = { kind: "miss" }
const failed = (message: string): Outcome => ({ kind: "fail", message })

const PIRANESI_SUMMARY = "Piranesi's house is no ordinary building: its rooms are infinite, its corridors endless, its walls lined with thousands upon thousands of statues."

/** Per code, what each provider answers. */
function scenarios(): Record<string, Record<string, Outcome>> {
  const piranesi = (over: Partial<Variant>): Variant => ({ title: "Piranesi", authors: ["Susanna Clarke"], ...over })
  return {
    [MOCK_CODES.everywhere]: {
      openlibrary: hit(piranesi({ publisher: "Bloomsbury Publishing", published_date: "2020", page_count: 272, summary: PIRANESI_SUMMARY, language: "en", binding: "hardcover", cover: "piranesi-ol", confidence: 1 })),
      googlebooks: hit(piranesi({ publisher: "Bloomsbury", published_date: "2020-09-15", page_count: 274, summary: `${PIRANESI_SUMMARY} Piranesi lives there happily, but there is another person in the house.`, language: "en", categories: ["Fiction", "Fantasy"], binding: "hardcover", cover: "piranesi-gb", confidence: 1 })),
      dnb: hit(piranesi({ authors: ["Clarke, Susanna"], publisher: "Bloomsbury Berlin", published_date: "2021", page_count: 336, language: "de", binding: "paperback", cover: null, confidence: 0.9 })),
      hardcover: failed("Hardcover rejected the API token (HTTP 401)"),
    },
    [MOCK_CODES.fallback]: {
      openlibrary: MISS,
      googlebooks: hit({ title: "Die Wand", authors: ["Marlen Haushofer"], publisher: "Claassen", published_date: "2004", page_count: 272, language: "de", summary: "Eine Frau bleibt allein in den Bergen zurück.", cover: "wand-gb", confidence: 1 }),
      dnb: hit({ title: "Die Wand", subtitle: "Roman", authors: ["Haushofer, Marlen"], publisher: "List", published_date: "2012", page_count: 288, language: "de", cover: null, confidence: 0.95 }),
      hardcover: MISS,
    },
    [MOCK_CODES.defaultFails]: {
      openlibrary: failed("Open Library did not answer within 8 s"),
      googlebooks: hit({ title: "The Dispossessed", authors: ["Ursula K. Le Guin"], publisher: "Harper Voyager", published_date: "2017", page_count: 400, language: "en", categories: ["Science fiction"], cover: "dispossessed-gb", confidence: 1 }),
      dnb: MISS,
      hardcover: hit({ title: "The Dispossessed: An Ambiguous Utopia", authors: ["Ursula K. Le Guin"], published_date: "1974", page_count: 387, cover: "dispossessed-hc", confidence: 0.92 }),
    },
    [MOCK_CODES.unreachable]: {
      openlibrary: failed("The provider did not answer within 8 s"),
      googlebooks: failed("The provider's rate limit or quota is exhausted (HTTP 429)"),
      dnb: MISS,
      hardcover: MISS,
    },
    [MOCK_CODES.batchA]: { openlibrary: hit({ title: "Things Fall Apart", authors: ["Chinua Achebe"], publisher: "Anchor", published_date: "1994", page_count: 209, language: "en", cover: "tfa-ol" }), googlebooks: MISS, dnb: MISS, hardcover: MISS },
    [MOCK_CODES.batchB]: { openlibrary: hit({ title: "Slaughterhouse-Five", authors: ["Kurt Vonnegut"], publisher: "Dial Press", published_date: "1999", page_count: 215, language: "en", cover: "sh5-ol" }), googlebooks: MISS, dnb: MISS, hardcover: MISS },
    [MOCK_CODES.duplicate]: {
      openlibrary: hit({ title: "The Left Hand of Darkness", authors: ["Ursula K. Le Guin"], publisher: "Ace", published_date: "1987", page_count: 304, language: "en", cover: "lhod-ol" }),
      googlebooks: MISS,
      dnb: MISS,
      hardcover: MISS,
    },
  }
}

const slugColour = (slug: string): string => {
  let h = 0
  for (const c of slug) h = (h * 31 + c.charCodeAt(0)) % 360
  return `hsl(${h} 38% 26%)`
}

const hslToHex = (hsl: string): string => {
  const m = /hsl\((\d+) (\d+)% (\d+)%\)/.exec(hsl)
  if (!m) return "#44352b"
  const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100]
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    const a = s * Math.min(l, 1 - l)
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(255 * c).toString(16).padStart(2, "0")
  }
  return `#${f(0)}${f(8)}${f(4)}`
}

const NULLABLE_FIELDS = ["subtitle", "publisher", "published_date", "language", "page_count", "summary", "binding"] as const

/**
 * What `booklib.providers.base.BookCandidate` serialises, every key present (`null` when the provider has nothing).
 * Providers never send edition, series or live-price fields, so the mock does not either; `lookup.test.ts` pins the key set to the backend model.
 */
function candidateOf(provider: string, code: string, v: Variant) {
  const nullable = Object.fromEntries(NULLABLE_FIELDS.map((k) => [k, v[k] ?? null])) as Record<(typeof NULLABLE_FIELDS)[number], string | number | null>
  return {
    ...nullable,
    title: v.title,
    authors: v.authors,
    barcode: code,
    isbn10: null,
    categories: v.categories ?? [],
    dimensions: null,
    list_price: null,
    currency: null,
    availability: null,
    community_rating: null,
    community_ratings_count: null,
    cover_url: v.cover ? `/api/v1/mock-covers/${v.cover}` : null,
    provider,
    provider_url: `https://example.org/${provider}/${code}`,
    confidence: v.confidence ?? 1,
    field_sources: {},
  }
}

const MERGE_FIELDS = ["title", "subtitle", "authors", "publisher", "published_date", "language", "page_count", "summary", "binding", "categories", "cover_url"] as const

/** Best-of-all candidate with `field_sources` (default provider preferred), like the backend's `merged`. */
function mergeCandidates(candidates: ReturnType<typeof candidateOf>[], defaultKey: string | null) {
  if (candidates.length === 0) return null
  const ordered = [...candidates].sort((a, b) => Number(b.provider === defaultKey) - Number(a.provider === defaultKey))
  const merged: Record<string, unknown> = { ...ordered[0], field_sources: {} }
  const sources: Record<string, string> = {}
  for (const field of MERGE_FIELDS) {
    const donor = ordered.find((c) => {
      const value = c[field]
      return Array.isArray(value) ? value.length > 0 : value !== null && value !== ""
    })
    merged[field] = donor ? donor[field] : merged[field]
    if (donor) sources[field] = donor.provider
  }
  return { ...merged, field_sources: sources }
}

/** Candidate keys that are not book fields (provenance and provider extras): left out when a candidate becomes a book. */
const PROVENANCE_FIELDS = new Set(["cover_url", "provider", "provider_url", "confidence", "field_sources", "list_price", "currency", "availability", "community_rating", "community_ratings_count"])

const DELAY_ALL_MS = 1200

export interface LookupContext {
  json: Json
  fail: Fail
  needAuth: (req: MockRequest) => MockResponse | null
  providers: () => MockProvider[]
  findByBarcode: (code: string) => { id: string } | undefined
  createBook: (req: MockRequest) => MockResponse
  /** Points an existing book at another image (cover upload / cover from URL on the edit page). */
  setCover: (req: MockRequest, id: string, imageId: string) => MockResponse
  /** The cover a book in the collection owns under this image id (null: not one of theirs, so it is an upload or a provider cover). */
  ownedImage: (id: string) => MockResponse | null
}

type FieldError = { field: string; message: string; type: string }
type Check = (input: Record<string, unknown>, partial: boolean) => FieldError | null

const REQUIRED_TITLE: Check = (input, partial) => (!partial && !(typeof input.title === "string" && input.title.trim()) ? { field: "title", message: "Field required", type: "missing" } : null)
const BLANK_TITLE: Check = (input) => (typeof input.title === "string" && !input.title.trim() ? { field: "title", message: "String should have at least 1 character", type: "string_too_short" } : null)
const BARCODE: Check = (input) => {
  const code = input.barcode
  const bad = typeof code === "string" && code.trim() && !isValidEan13(code.replace(/[-s]/g, ""))
  return bad ? { field: "barcode", message: "Value error, the barcode is not a valid ISBN-10, ISBN-13/EAN-13 or UPC-A code (bad length or checksum)", type: "value_error" } : null
}
const RATING: Check = (input) => (typeof input.rating === "number" && (input.rating < 0 || input.rating > 5) ? { field: "rating", message: "Input should be less than or equal to 5", type: "less_than_equal" } : null)
const PAGES: Check = (input) => (typeof input.page_count === "number" && input.page_count < 0 ? { field: "page_count", message: "Input should be greater than or equal to 0", type: "greater_than_equal" } : null)

/** Validation the real backend does that the e2e suite relies on (422 envelope with `details.errors`). */
export function validateBookInput(input: Record<string, unknown>, fail: Fail, partial = false): MockResponse | null {
  const errors = [REQUIRED_TITLE, BLANK_TITLE, BARCODE, RATING, PAGES].map((check) => check(input, partial)).filter((e): e is FieldError => e !== null)
  if (errors.length === 0) return null
  return fail(422, "validation_error", "The request body is not valid", { errors: errors.map((e) => ({ loc: ["body", e.field], message: e.message, type: e.type })) })
}

export function createLookupRoutes(ctx: LookupContext) {
  const { json, fail, needAuth } = ctx
  let uploads = 0

  const activeProviders = () => ctx.providers().filter((p) => p.enabled && p.configured)
  const defaultKey = () => activeProviders().find((p) => p.is_default)?.key ?? activeProviders()[0]?.key ?? null

  const outcomeFor = (code: string, provider: string): Outcome => scenarios()[code]?.[provider] ?? MISS

  const resultFor = (code: string, provider: string) => {
    const outcome = outcomeFor(code, provider)
    if (outcome.kind === "fail") return { provider, ok: false, error: outcome.message, candidate: null }
    if (outcome.kind === "miss") return { provider, ok: true, error: null, candidate: null }
    return { provider, ok: true, error: null, candidate: candidateOf(provider, code, outcome.variant) }
  }

  const barcode = (req: MockRequest, rawCode: string): MockResponse => {
    const code = rawCode.replace(/[-\s]/g, "")
    if (!isValidEan13(code)) return fail(422, "invalid_barcode", `'${rawCode}' is not a valid ISBN-10, ISBN-13/EAN-13 or UPC-A code (bad length or checksum)`)
    const requested = req.search.get("provider")
    const active = activeProviders().filter((p) => p.capabilities.includes("metadata"))
    const dflt = defaultKey()
    let results
    let delayMs: number | undefined
    if (requested === "all") {
      results = active.map((p) => resultFor(code, p.key))
      delayMs = DELAY_ALL_MS
    } else if (requested) {
      if (!ctx.providers().some((p) => p.key === requested)) return fail(404, "provider_not_found", `Unknown provider '${requested}'`)
      results = [resultFor(code, requested)]
    } else {
      results = []
      for (const p of [...active].sort((a, b) => Number(b.key === dflt) - Number(a.key === dflt))) {
        const r = resultFor(code, p.key)
        results.push(r)
        if (r.ok && r.candidate) break
      }
    }
    const dup = ctx.findByBarcode(code)
    const hits = results.flatMap((r) => (r.candidate ? [r.candidate] : []))
    return { ...json({ code: rawCode, normalised_code: code, results, default_provider: dflt, duplicate_book_id: dup?.id ?? null, merged: mergeCandidates(hits, dflt) }), delayMs }
  }

  const textCatalogue = () => {
    const all = new Map<string, { provider: string; candidate: ReturnType<typeof candidateOf> }[]>()
    for (const [code, byProvider] of Object.entries(scenarios())) {
      for (const [provider, outcome] of Object.entries(byProvider)) {
        if (outcome.kind !== "hit") continue
        const list = all.get(provider) ?? []
        list.push({ provider, candidate: candidateOf(provider, code, outcome.variant) })
        all.set(provider, list)
      }
    }
    return all
  }

  const tokens = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter((t) => t.length > 1)

  const score = (title: string, author: string, c: ReturnType<typeof candidateOf>) => {
    const want = tokens(`${title} ${author}`)
    if (want.length === 0) return 0
    const have = new Set(tokens(`${c.title} ${c.authors.join(" ")}`))
    const found = want.filter((t) => have.has(t) || [...have].some((h) => h.length > 3 && t.length > 3 && (h.startsWith(t.slice(0, 4)) || t.startsWith(h.slice(0, 4))))).length
    return Math.round((found / want.length) * 100) / 100
  }

  const text = (req: MockRequest): MockResponse => {
    const title = req.search.get("title") ?? ""
    const author = req.search.get("author") ?? ""
    if (!title.trim()) return fail(422, "validation_error", "title: Field required")
    const requested = req.search.get("provider")
    const catalogue = textCatalogue()
    const searchable = activeProviders().filter((p) => p.capabilities.includes("search_by_text") && (!requested || requested === "all" || requested === p.key))
    const results = searchable.map((p) => {
      if (p.key === "hardcover") return { provider: p.key, ok: false, error: "Hardcover rejected the API token (HTTP 401)", candidates: [] }
      const ranked = (catalogue.get(p.key) ?? [])
        .map(({ candidate }) => ({ ...candidate, confidence: score(title, author, candidate) }))
        .filter((c) => c.confidence >= 0.4)
        .sort((a, b) => b.confidence - a.confidence)
      return { provider: p.key, ok: true, error: null, candidates: ranked }
    })
    return json({ results })
  }

  const importCandidate = (req: MockRequest): MockResponse => {
    const denied = needAuth(req)
    if (denied) return denied
    const body = (req.body ?? {}) as { candidate?: ReturnType<typeof candidateOf>; extra?: Record<string, unknown> }
    const c = body.candidate
    if (!c?.title) return fail(422, "validation_error", "candidate.title: Field required")
    const dup = c.barcode ? ctx.findByBarcode(c.barcode) : undefined
    if (dup) return fail(409, "barcode_exists", `A book with barcode ${c.barcode} already exists`, { book_id: dup.id })
    const fields = Object.fromEntries(Object.entries(c).filter(([k]) => !PROVENANCE_FIELDS.has(k)))
    const cover = c.cover_url?.split("/").pop()
    return ctx.createBook({
      ...req,
      body: { ...fields, ...body.extra, metadata_source: c.provider, ...(cover ? { cover_image_id: `cover-${cover}` } : {}) },
    })
  }

  const coverImage = (id: string): MockResponse => {
    const slug = id.replace(/^(cover:|cover-|mock-covers\/)/, "")
    const names: Record<string, [string, string]> = {
      "piranesi-ol": ["Piranesi", "Susanna Clarke"],
      "piranesi-gb": ["Piranesi", "Susanna Clarke"],
      "wand-gb": ["Die Wand", "Marlen Haushofer"],
      "dispossessed-gb": ["The Dispossessed", "Ursula K. Le Guin"],
      "dispossessed-hc": ["The Dispossessed", "Ursula K. Le Guin"],
      "tfa-ol": ["Things Fall Apart", "Chinua Achebe"],
      "sh5-ol": ["Slaughterhouse-Five", "Kurt Vonnegut"],
      "lhod-ol": ["The Left Hand of Darkness", "Ursula K. Le Guin"],
      "wish-gormenghast": ["The Gormenghast Novels", "Mervyn Peake"],
      "wish-waves": ["The Waves", "Virginia Woolf"],
      "wish-solaris": ["Solaris", "Stanisław Lem"],
      "wish-wolf-hall": ["Wolf Hall", "Hilary Mantel"],
    }
    const [title, author] = names[slug] ?? ["Uploaded cover", "Codex"]
    const colour = hslToHex(slugColour(slug))
    return { status: 200, body: new TextEncoder().encode(coverSvg(title, author, colour)), headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=3600" } }
  }

  const uploadImage = (req: MockRequest): MockResponse => needAuth(req) ?? json({ id: `img-${++uploads}`, width: 800, height: 1200 }, 201)

  type Route = [method: string, pattern: RegExp, handler: (req: MockRequest, ...groups: string[]) => MockResponse]
  const routes: Route[] = [
    ["GET", /^\/lookup\/barcode\/([^/]+)$/, barcode],
    ["GET", /^\/lookup\/text$/, text],
    ["POST", /^\/lookup\/candidate\/import$/, importCandidate],
    ["GET", /^\/mock-covers\/([^/]+)$/, (_r, slug) => coverImage(slug)],
    ["GET", /^\/images\/((?:img-|cover-)[^/]+)$/, (_r, id) => ctx.ownedImage(id) ?? coverImage(id)],
    ["POST", /^\/images$/, uploadImage],
    ["POST", /^\/books\/([^/]+)\/cover$/, (r, id) => ctx.setCover(r, id, `img-${++uploads}`)],
    ["POST", /^\/books\/([^/]+)\/cover-from-url$/, (r, id) => ctx.setCover(r, id, `cover-${String((r.body as { url?: string } | null)?.url ?? "remote").split("/").pop()}`)],
  ]
  return { routes }
}
