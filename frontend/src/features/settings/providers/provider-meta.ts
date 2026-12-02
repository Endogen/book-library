import type { Provider } from "@/lib/api/schemas"

/** Static, UI-only knowledge about the built-in providers: where to get keys and what to expect. */
export interface ProviderMeta {
  /** Two or three letters for the monogram. */
  monogram: string
  /** CSS colour token (theme aware) behind the monogram. */
  tone: "oxblood" | "forest" | "brass" | "navy"
  blurb: string
  /** Where to obtain credentials / read the terms. */
  links: { label: string; href: string }[]
  /** Honest caveats shown on the card. */
  caveat?: string
  experimental?: boolean
  /** Verified only against recorded fixtures: the Test button is the real check. */
  unverified?: boolean
}

const META: Record<string, ProviderMeta> = {
  openlibrary: {
    monogram: "OL",
    tone: "forest",
    blurb: "The open, community-edited catalogue. No account, no key.",
    links: [{ label: "Open Library API", href: "https://openlibrary.org/developers/api" }],
  },
  googlebooks: {
    monogram: "GB",
    tone: "navy",
    blurb: "Broad coverage with shop prices. Works without a key, but the shared daily quota runs out quickly, so add your own.",
    links: [
      { label: "Create an API key", href: "https://console.cloud.google.com/apis/credentials" },
      { label: "Books API guide", href: "https://developers.google.com/books/docs/v1/using#APIKey" },
    ],
  },
  hardcover: {
    monogram: "HC",
    tone: "oxblood",
    blurb: "Reader community with ratings and summaries. Needs a free account token.",
    links: [{ label: "Get your API token", href: "https://hardcover.app/account/api" }],
    unverified: true,
  },
  dnb: {
    monogram: "DNB",
    tone: "brass",
    blurb: "The German National Library: authoritative for German-language editions. No key.",
    links: [{ label: "DNB SRU interface", href: "https://www.dnb.de/EN/Professionell/Metadatendienste/Datenbezug/SRU/sru_node.html" }],
  },
  isbndb: {
    monogram: "IS",
    tone: "navy",
    blurb: "A commercial ISBN database with covers and merchant prices. Needs a paid or trial key.",
    links: [{ label: "ISBNdb plans and API keys", href: "https://isbndb.com/apidocs/v2" }],
    unverified: true,
  },
  amazon: {
    monogram: "AZ",
    tone: "brass",
    blurb: "Product data and prices through the Product Advertising API 5.0. Requires an Amazon Associates account.",
    links: [
      { label: "Associates credentials", href: "https://affiliate-program.amazon.com/assoc_credentials/home" },
      { label: "PA-API 5.0 documentation", href: "https://webservices.amazon.com/paapi5/documentation/" },
    ],
    caveat:
      "Amazon is retiring PA-API 5.0 and currently answers 403 AccessDeniedException for new and most accounts. Treat this provider as experimental and use Test to see what Amazon says.",
    experimental: true,
    unverified: true,
  },
}

const FALLBACK: ProviderMeta = { monogram: "?", tone: "brass", blurb: "A custom provider.", links: [] }

export function providerMeta(provider: Pick<Provider, "key" | "name">): ProviderMeta {
  const known = META[provider.key]
  if (known) return known
  return { ...FALLBACK, monogram: provider.name.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase() || "?" }
}

/** No required credential: nothing to configure to start using it. */
export const isKeyless = (provider: Provider) => !provider.config_schema.some((f) => f.required)

/** Works without one, but offers an optional secret (Google Books' API key lifts the shared quota). */
export const hasOptionalKey = (provider: Provider) => provider.config_schema.some((f) => f.secret && !f.required)

export const CAPABILITY_LABELS = {
  metadata: "Metadata",
  cover: "Covers",
  price: "Prices",
  search_by_text: "Text search",
} as const
